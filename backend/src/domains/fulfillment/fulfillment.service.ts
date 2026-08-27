import { BadRequestException, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { InventoryLedgerService } from '@/domains/inventory/inventory-ledger.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { WechatProviderService, WechatRefundResource } from '@/applications/mall/wechat-provider.service';
import {
  CreateOrderDto,
  CreatePaymentDto,
  CreatePrinterConfigDto,
  CreatePrinterDto,
  CreatePrintTemplateDto,
  CreateRefundDto,
  CreateSaleReturnDto,
  CreateShipmentDto,
  UpdatePrinterConfigDto,
  UpdatePrinterDto,
  UpdatePrintTemplateDto,
} from './dto/fulfillment.dto';

@Injectable()
export class FulfillmentService {
  constructor(
    private readonly prisma: TenantPrismaService,
    private readonly ledger: InventoryLedgerService,
    @Optional() private readonly wechatProvider?: WechatProviderService,
  ) {}

  listOrders() {
    return this.prisma.order.findMany({
      where: this.prisma.withTenantWhere({ deletedAt: null }),
      include: {
        customer: true,
        items: { include: { sku: true, warehouse: true } },
        shipments: true,
        payments: true,
      },
      orderBy: { id: 'desc' },
    });
  }

  getOrder(id: number) {
    return this.findOrThrow(
      this.prisma.order.findFirst({
        where: this.prisma.withTenantWhere({ id, deletedAt: null }),
        include: {
          customer: true,
          items: { include: { sku: true, warehouse: true, shipmentItems: true } },
          shipments: { include: { items: true } },
          payments: { include: { refunds: true } },
          saleReturns: { include: { items: true } },
        },
      }),
      '订单不存在',
    );
  }

  listShipments() {
    return this.prisma.shipment.findMany({
      where: this.prisma.withTenantWhere({ deletedAt: null }),
      include: { order: true, warehouse: true, items: { include: { sku: true } } },
      orderBy: { id: 'desc' },
    });
  }

  listSaleReturns() {
    return this.prisma.saleReturn.findMany({
      where: this.prisma.withTenantWhere({ deletedAt: null }),
      include: { order: true, shipment: true, items: true },
      orderBy: { id: 'desc' },
    });
  }

  listPayments() {
    return this.prisma.payment.findMany({
      where: this.prisma.withTenantWhere({ deletedAt: null }),
      include: { refunds: true },
      orderBy: { id: 'desc' },
    });
  }

  listRefunds() {
    return this.prisma.paymentRefund.findMany({
      where: this.prisma.withTenantWhere(),
      include: { payment: true },
      orderBy: { id: 'desc' },
    });
  }

  async createOrder(
    dto: CreateOrderDto,
    userId?: number,
    type: 'SALE' | 'MALL' = 'SALE',
  ) {
    this.uniqueItems(dto.items.map((item) => item.skuId));
    const tenantId = this.prisma.requireTenantId();
    const total = dto.items.reduce(
      (sum, item) => sum.add(new Prisma.Decimal(item.price).mul(item.quantity)),
      new Prisma.Decimal(0),
    );
    const discount = new Prisma.Decimal(dto.discount ?? 0);
    const freight = new Prisma.Decimal(dto.freight ?? 0);
    if (discount.gt(total)) throw new BadRequestException('优惠金额不能超过商品总额');

    return this.prisma.order.create({
      data: this.prisma.withTenantData({
        orderNo: this.number('SO'),
        type,
        customerId: dto.customerId,
        totalAmount: total,
        discount,
        freight,
        payable: total.sub(discount).add(freight),
        createdBy: userId,
        receiverName: dto.receiverName?.trim(),
        receiverPhone: dto.receiverPhone?.trim(),
        receiverAddress: dto.receiverAddress?.trim(),
        customerAddressId: dto.customerAddressId,
        remark: dto.remark?.trim(),
        items: {
          create: dto.items.map((item) => ({
            ...item,
            amount: new Prisma.Decimal(item.price).mul(item.quantity),
          })),
        },
      }) as any,
    });
  }

  /**
   * Mall checkout is a reservation operation, rather than a plain order
   * insert. Keeping the reservation, coupon consumption and cart mutation in
   * this transaction prevents two checkouts from selling the same stock and
   * prevents a failed checkout from burning a coupon.
   */
  async createMallOrder(dto: CreateOrderDto, couponReceiveId?: number, cartIds: number[] = []) {
    this.uniqueItems(dto.items.map((item) => item.skuId));
    const tenantId = this.prisma.requireTenantId();
    return this.prisma.runInSerializableTransaction(async (tx) => {
      const total = dto.items.reduce(
        (sum, item) => sum.add(new Prisma.Decimal(item.price).mul(item.quantity)),
        new Prisma.Decimal(0),
      );
      let discount = new Prisma.Decimal(dto.discount ?? 0);

      if (couponReceiveId) {
        const now = new Date();
        const received = await tx.couponReceive.findFirst({
          where: { tenantId, id: couponReceiveId, customerId: dto.customerId, status: 'UNUSED', validFrom: { lte: now }, validTo: { gte: now } },
          include: { coupon: true },
        });
        if (!received || !received.coupon.isEnabled || received.coupon.deletedAt) throw new BadRequestException('优惠券不可使用');
        if (total.lt(received.coupon.thresholdAmount)) throw new BadRequestException('订单金额未达到优惠券门槛');
        const coupon = received.coupon;
        const candidate = coupon.type === 'DISCOUNT'
          ? total.sub(total.mul(new Prisma.Decimal(coupon.discountRate ?? 100)).div(100))
          : new Prisma.Decimal(coupon.discountAmount);
        const capped = coupon.maxDiscountAmount && candidate.gt(coupon.maxDiscountAmount) ? coupon.maxDiscountAmount : candidate;
        discount = Prisma.Decimal.max(discount, Prisma.Decimal.min(total, capped));
        const claimed = await tx.couponReceive.updateMany({
          where: { tenantId, id: couponReceiveId, customerId: dto.customerId, status: 'UNUSED' },
          data: { status: 'USED', usedAt: now, orderId: undefined },
        });
        if (claimed.count !== 1) throw new BadRequestException('优惠券已被使用');
        await tx.coupon.update({ where: { tenantId, id: coupon.id }, data: { usedCount: { increment: 1 } } });
      }
      if (discount.gt(total)) discount = total;
      if (new Prisma.Decimal(dto.freight ?? 0).lt(0)) throw new BadRequestException('运费不能为负数');
      const freight = new Prisma.Decimal(dto.freight ?? 0);
      const order = await tx.order.create({
        data: {
          tenantId,
          orderNo: this.number('MO'),
          type: 'MALL',
          customerId: dto.customerId,
          totalAmount: total,
          discount,
          freight,
          payable: total.sub(discount).add(freight),
          status: 'CONFIRMED',
          receiverName: dto.receiverName?.trim(),
          receiverPhone: dto.receiverPhone?.trim(),
          receiverAddress: dto.receiverAddress?.trim(),
          customerAddressId: dto.customerAddressId,
          remark: dto.remark?.trim(),
          items: { create: dto.items.map((item) => ({ ...item, amount: new Prisma.Decimal(item.price).mul(item.quantity) })) },
          couponReceives: couponReceiveId
            ? { connect: { tenantId_id: { tenantId, id: couponReceiveId } } }
            : undefined,
        } as any,
      });
      for (const item of dto.items) await this.ledger.reserve(tx, tenantId, item.skuId, item.warehouseId, item.quantity);
      if (cartIds.length) await tx.cart.updateMany({ where: { tenantId, customerId: dto.customerId, id: { in: cartIds }, selected: true }, data: { selected: false } });
      return order;
    });
  }

  async confirmOrder(id: number) {
    const tenantId = this.prisma.requireTenantId();
    await this.prisma.runInSerializableTransaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: { tenantId, id, deletedAt: null },
        include: { items: true },
      });
      if (!order) throw new NotFoundException('订单不存在');
      const claimed = await tx.order.updateMany({
        where: { tenantId, id, status: 'PENDING' },
        data: { status: 'CONFIRMED' },
      });
      if (claimed.count !== 1) throw new BadRequestException('只有待处理订单可以确认');
      for (const item of order.items) {
        await this.ledger.reserve(tx, tenantId, item.skuId, item.warehouseId, item.quantity);
      }
    });
    return { id, status: 'CONFIRMED' };
  }

  async cancelOrder(id: number) {
    const tenantId = this.prisma.requireTenantId();
    await this.prisma.runInSerializableTransaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: { tenantId, id, deletedAt: null },
        include: { items: true },
      });
      if (!order) throw new NotFoundException('订单不存在');
      if (!['PENDING', 'CONFIRMED'].includes(order.status) || order.paid.gt(0)) {
        throw new BadRequestException('当前订单不能取消');
      }
      const activeShipments = await tx.shipment.count({
        where: {
          tenantId,
          orderId: id,
          status: { in: ['PENDING', 'SHIPPED', 'RECEIVED'] },
          deletedAt: null,
        },
      });
      if (activeShipments > 0) throw new BadRequestException('存在未取消的发货单，订单不能取消');
      const claimed = await tx.order.updateMany({
        where: { tenantId, id, status: order.status, paid: order.paid },
        data: { status: 'CANCELLED', cancelDate: new Date() },
      });
      if (claimed.count !== 1) throw new BadRequestException('订单状态已变化');
      if (order.status === 'CONFIRMED') {
        for (const item of order.items) {
          await this.ledger.release(tx, tenantId, item.skuId, item.warehouseId, item.quantity);
        }
      }
      await tx.payment.updateMany({
        where: { tenantId, orderId: order.id, status: 'PENDING', deletedAt: null },
        data: { status: 'CANCELLED', failReason: 'ORDER_CANCELLED' },
      });
      const couponReceives = await tx.couponReceive.findMany({
        where: { tenantId, orderId: order.id, status: 'USED' },
      });
      for (const receive of couponReceives) {
        const returned = await tx.couponReceive.updateMany({
          where: { tenantId, id: receive.id, orderId: order.id, status: 'USED' },
          data: { status: 'UNUSED', usedAt: null, orderId: null },
        });
        if (returned.count === 1) {
          await tx.coupon.updateMany({
            where: { tenantId, id: receive.couponId, usedCount: { gt: 0 } },
            data: { usedCount: { decrement: 1 } },
          });
        }
      }
    });
    return { id, status: 'CANCELLED' };
  }

  async createShipment(dto: CreateShipmentDto, userId: number) {
    this.uniqueItems(dto.items.map((item) => item.orderItemId));
    const tenantId = this.prisma.requireTenantId();
    return this.prisma.runInSerializableTransaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: {
          tenantId,
          id: dto.orderId,
          deletedAt: null,
          status: { in: ['CONFIRMED', 'PROCESSING'] },
        },
        include: {
          items: {
            include: {
              sku: true,
              shipmentItems: { include: { shipment: true } },
            },
          },
        },
      });
      if (!order) throw new NotFoundException('可发货订单不存在');

      const items = dto.items.map((input) => {
        const item = order.items.find((candidate) => candidate.id === input.orderItemId);
        if (!item || item.warehouseId !== dto.warehouseId) {
          throw new BadRequestException('发货明细或仓库无效');
        }
        const allocated = item.shipmentItems
          .filter((entry) => entry.shipment.status !== 'CANCELLED' && !entry.shipment.deletedAt)
          .reduce((sum, entry) => sum + entry.quantity, 0);
        if (allocated + input.quantity > item.quantity) {
          throw new BadRequestException('累计发货数量超过订单数量');
        }
        return {
          orderItemId: item.id,
          skuId: item.skuId,
          warehouseId: dto.warehouseId,
          quantity: input.quantity,
          costSnapshot: item.sku.costPrice,
        };
      });

      return tx.shipment.create({
        data: {
          tenantId,
          shipmentNo: this.number('FH'),
          orderId: order.id,
          warehouseId: dto.warehouseId,
          logisticsCompany: dto.logisticsCompany?.trim(),
          trackingNo: dto.trackingNo?.trim() || null,
          remark: dto.remark?.trim(),
          createdBy: userId,
          items: { create: items },
        } as any,
      });
    });
  }

  async ship(id: number, userId: number) {
    const tenantId = this.prisma.requireTenantId();
    await this.prisma.runInSerializableTransaction(async (tx) => {
      const shipment = await tx.shipment.findFirst({
        where: { tenantId, id, deletedAt: null },
        include: { items: { include: { orderItem: true } } },
      });
      if (!shipment) throw new NotFoundException('发货单不存在');
      const claimed = await tx.shipment.updateMany({
        where: { tenantId, id, status: 'PENDING' },
        data: { status: 'SHIPPED' },
      });
      if (claimed.count !== 1) throw new BadRequestException('发货单已处理');

      for (const item of shipment.items) {
        const orderItem = item.orderItem;
        if (orderItem.shipped + item.quantity > orderItem.quantity) {
          throw new BadRequestException('累计发货数量超过订单数量');
        }
        await this.ledger.release(
          tx,
          tenantId,
          item.skuId,
          item.warehouseId,
          item.quantity,
        );
        await this.ledger.apply(tx, tenantId, {
          operationKey: `shipment:${id}:${item.id}`,
          type: 'OUT_SALE',
          skuId: item.skuId,
          warehouseId: item.warehouseId,
          quantity: -item.quantity,
          unitCost: item.costSnapshot ?? undefined,
          bizType: 'SHIPMENT',
          bizId: id,
          bizNo: shipment.shipmentNo,
          createdBy: userId,
        });
        const updated = await tx.orderItem.updateMany({
          where: {
            tenantId,
            id: item.orderItemId,
            shipped: { lte: orderItem.quantity - item.quantity },
          },
          data: { shipped: { increment: item.quantity } },
        });
        if (updated.count !== 1) throw new BadRequestException('累计发货数量超过订单数量');
      }

      const orderItems = await tx.orderItem.findMany({
        where: { tenantId, orderId: shipment.orderId },
        select: { quantity: true, shipped: true },
      });
      const remaining = orderItems.some((item) => item.shipped < item.quantity);
      await tx.order.updateMany({
        where: {
          tenantId,
          id: shipment.orderId,
          status: { in: ['CONFIRMED', 'PROCESSING'] },
        },
        data: {
          status: remaining ? 'PROCESSING' : 'SHIPPED',
          shipStatus: remaining ? 'PARTIAL' : 'SHIPPED',
          shipDate: new Date(),
        },
      });
    });
    return { id, status: 'SHIPPED' };
  }

  async cancelShipment(id: number) {
    const changed = await this.prisma.shipment.updateMany({
      where: this.prisma.withTenantWhere({ id, status: 'PENDING', deletedAt: null }),
      data: { status: 'CANCELLED' },
    });
    if (changed.count !== 1) throw new BadRequestException('只有待发货单可以取消');
    return { id, status: 'CANCELLED' };
  }

  async receiveShipment(id: number) {
    const tenantId = this.prisma.requireTenantId();
    await this.prisma.runInSerializableTransaction(async (tx) => {
      const shipment = await tx.shipment.findFirst({
        where: { tenantId, id, deletedAt: null },
      });
      if (!shipment) throw new NotFoundException('发货单不存在');
      const claimed = await tx.shipment.updateMany({
        where: { tenantId, id, status: 'SHIPPED' },
        data: { status: 'RECEIVED' },
      });
      if (claimed.count !== 1) throw new BadRequestException('只有已发货单可以确认收货');
      const outstanding = await tx.shipment.count({
        where: {
          tenantId,
          orderId: shipment.orderId,
          status: { in: ['PENDING', 'SHIPPED'] },
          deletedAt: null,
        },
      });
      if (outstanding === 0) {
        await tx.order.updateMany({
          where: { tenantId, id: shipment.orderId, status: 'SHIPPED' },
          data: { status: 'COMPLETED', shipStatus: 'RECEIVED', receiveDate: new Date() },
        });
      }
    });
    return { id, status: 'RECEIVED' };
  }

  async createSaleReturn(dto: CreateSaleReturnDto, userId: number) {
    this.uniqueItems(dto.items.map((item) => item.shipmentItemId));
    const tenantId = this.prisma.requireTenantId();
    return this.prisma.runInSerializableTransaction(async (tx) => {
      const shipment = await tx.shipment.findFirst({
        where: {
          tenantId,
          id: dto.shipmentId,
          status: { in: ['SHIPPED', 'RECEIVED'] },
          deletedAt: null,
        },
        include: {
          order: { include: { items: true } },
          items: { include: { returnItems: { include: { return: true } } } },
        },
      });
      if (!shipment) throw new NotFoundException('可退货发货单不存在');

      let total = new Prisma.Decimal(0);
      const items = dto.items.map((input) => {
        const shipped = shipment.items.find(
          (candidate) => candidate.id === input.shipmentItemId,
        );
        if (!shipped) throw new BadRequestException('发货明细不存在');
        const returned = shipped.returnItems
          .filter((item) => item.return.status !== 'CANCELLED' && !item.return.deletedAt)
          .reduce((sum, item) => sum + item.quantity, 0);
        if (returned + input.quantity > shipped.quantity) {
          throw new BadRequestException('退货数量超过已发货数量');
        }
        const orderItem = shipment.order.items.find(
          (item) => item.id === shipped.orderItemId,
        );
        if (!orderItem) throw new BadRequestException('订单明细不存在');
        const amount = orderItem.price.mul(input.quantity);
        total = total.add(amount);
        return {
          shipmentItemId: shipped.id,
          orderItemId: orderItem.id,
          skuId: shipped.skuId,
          quantity: input.quantity,
          price: orderItem.price,
          amount,
          costSnapshot: shipped.costSnapshot,
        };
      });

      return tx.saleReturn.create({
        data: {
          tenantId,
          returnNo: this.number('XSTH'),
          shipmentId: shipment.id,
          orderId: shipment.orderId,
          customerId: shipment.order.customerId,
          warehouseId: shipment.warehouseId,
          totalAmount: total,
          createdBy: userId,
          remark: dto.remark?.trim(),
          items: { create: items },
        } as any,
      });
    });
  }

  async approveSaleReturn(id: number) {
    const changed = await this.prisma.saleReturn.updateMany({
      where: this.prisma.withTenantWhere({ id, status: 'PENDING', deletedAt: null }),
      data: { status: 'APPROVED' },
    });
    if (changed.count !== 1) {
      throw new BadRequestException('只有待审核销售退货可以审核');
    }
    return { id, status: 'APPROVED' };
  }

  async completeSaleReturn(id: number, userId: number) {
    const tenantId = this.prisma.requireTenantId();
    await this.prisma.runInSerializableTransaction(async (tx) => {
      const record = await tx.saleReturn.findFirst({
        where: { tenantId, id, deletedAt: null },
        include: { items: true },
      });
      if (!record) throw new NotFoundException('销售退货不存在');
      const claimed = await tx.saleReturn.updateMany({
        where: { tenantId, id, status: 'APPROVED' },
        data: { status: 'COMPLETED' },
      });
      if (claimed.count !== 1) throw new BadRequestException('销售退货已处理');
      for (const item of record.items) {
        await this.ledger.apply(tx, tenantId, {
          operationKey: `sale-return:${id}:${item.id}`,
          type: 'IN_SALE_RETURN',
          skuId: item.skuId,
          warehouseId: record.warehouseId,
          quantity: item.quantity,
          unitCost: item.costSnapshot ?? undefined,
          bizType: 'SALE_RETURN',
          bizId: id,
          bizNo: record.returnNo,
          createdBy: userId,
        });
      }
    });
    return { id, status: 'COMPLETED' };
  }

  async prepareMallWechatPayment(orderId: number, customerId: number) {
    const tenantId = this.prisma.requireTenantId();
    return this.prisma.runInSerializableTransaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: {
          tenantId,
          id: orderId,
          customerId,
          type: 'MALL',
          deletedAt: null,
          status: { in: ['PENDING', 'CONFIRMED'] },
        },
        include: { items: true },
      });
      if (!order) throw new NotFoundException('可支付商城订单不存在');
      const remaining = order.payable.sub(order.paid);
      if (remaining.lte(0)) throw new BadRequestException('订单无需重复支付');

      const existing = await tx.payment.findFirst({
        where: {
          tenantId,
          orderId,
          type: 'RECEIPT',
          method: 'WECHAT',
          status: 'PENDING',
          amount: remaining,
          deletedAt: null,
        },
        orderBy: { id: 'desc' },
      });
      if (existing) return existing;
      const otherPending = await tx.payment.count({
        where: { tenantId, orderId, status: 'PENDING', deletedAt: null },
      });
      if (otherPending > 0) throw new BadRequestException('订单存在进行中的支付');

      if (order.status === 'PENDING') {
        const claimed = await tx.order.updateMany({
          where: { tenantId, id: order.id, status: 'PENDING' },
          data: { status: 'CONFIRMED' },
        });
        if (claimed.count !== 1) throw new BadRequestException('订单状态已变化');
        for (const item of order.items) {
          await this.ledger.reserve(tx, tenantId, item.skuId, item.warehouseId, item.quantity);
        }
      }

      return tx.payment.create({
        data: {
          tenantId,
          type: 'RECEIPT',
          bizType: 'MALL_ORDER',
          orderId,
          amount: remaining,
          method: 'WECHAT',
          outTradeNo: this.number('MPAY'),
          callbackToken: randomBytes(24).toString('hex'),
          createdBy: null,
        },
      });
    });
  }

  async saveWechatPrepay(paymentId: number, prepayId: string) {
    const updated = await this.prisma.payment.updateMany({
      where: this.prisma.withTenantWhere({ id: paymentId, status: 'PENDING', method: 'WECHAT' }),
      data: { prepayId, tradeType: 'JSAPI', failReason: null },
    });
    if (updated.count !== 1) throw new BadRequestException('支付记录状态已变化');
  }

  async payMallOrderWithBalance(orderId: number, customerId: number) {
    const tenantId = this.prisma.requireTenantId();
    return this.prisma.runInSerializableTransaction(async (tx) => {
      const operationKey = `mall-order-pay:${orderId}`;
      const replay = await tx.balanceLog.findFirst({ where: { tenantId, operationKey } });
      if (replay) {
        const payment = await tx.payment.findFirst({
          where: { tenantId, orderId, method: 'BALANCE', status: 'COMPLETED', deletedAt: null },
          orderBy: { id: 'desc' },
        });
        if (!payment) throw new BadRequestException('余额支付幂等记录不完整');
        return payment;
      }

      const order = await tx.order.findFirst({
        where: {
          tenantId,
          id: orderId,
          customerId,
          type: 'MALL',
          deletedAt: null,
          status: { in: ['PENDING', 'CONFIRMED'] },
        },
        include: { items: true },
      });
      if (!order) throw new NotFoundException('可支付商城订单不存在');
      const amount = order.payable.sub(order.paid);
      if (amount.lte(0)) throw new BadRequestException('订单无需重复支付');
      const pending = await tx.payment.count({
        where: { tenantId, orderId, status: 'PENDING', deletedAt: null },
      });
      if (pending > 0) throw new BadRequestException('订单存在进行中的支付');

      const account = await tx.balanceAccount.findFirst({
        where: { tenantId, customerId, status: 'ACTIVE' },
      });
      if (!account || account.availableBalance.lt(amount)) {
        throw new BadRequestException('可用余额不足');
      }
      if (order.status === 'PENDING') {
        const claimed = await tx.order.updateMany({
          where: { tenantId, id: order.id, status: 'PENDING' },
          data: { status: 'CONFIRMED' },
        });
        if (claimed.count !== 1) throw new BadRequestException('订单状态已变化');
        for (const item of order.items) {
          await this.ledger.reserve(tx, tenantId, item.skuId, item.warehouseId, item.quantity);
        }
      }

      const after = account.availableBalance.sub(amount);
      const debited = await tx.balanceAccount.updateMany({
        where: {
          tenantId,
          id: account.id,
          status: 'ACTIVE',
          availableBalance: account.availableBalance,
        },
        data: {
          availableBalance: after,
          totalConsumed: { increment: amount },
        },
      });
      if (debited.count !== 1) throw new BadRequestException('余额已被并发修改，请重试');

      const payment = await tx.payment.create({
        data: {
          tenantId,
          type: 'RECEIPT',
          bizType: 'MALL_ORDER',
          orderId,
          amount,
          method: 'BALANCE',
          status: 'COMPLETED',
          outTradeNo: this.number('BPAY'),
          callbackToken: randomBytes(24).toString('hex'),
          thirdStatus: 'SUCCESS',
          paidAt: new Date(),
          createdBy: null,
        },
      });
      await tx.balanceLog.create({
        data: {
          tenantId,
          accountId: account.id,
          customerId,
          operationKey,
          type: 'CONSUME',
          changeAmount: amount.neg(),
          balanceBefore: account.availableBalance,
          balanceAfter: after,
          bizType: 'MALL_ORDER',
          bizId: orderId,
        },
      });
      await tx.order.update({
        where: { tenantId, id: order.id },
        data: { paid: order.payable, payStatus: 'PAID', payDate: new Date() },
      });
      return payment;
    });
  }

  async createPayment(dto: CreatePaymentDto, userId: number) {
    if (!!dto.orderId === !!dto.purchaseId) {
      throw new BadRequestException('支付必须且只能关联一种业务单据');
    }
    if (dto.orderId && dto.type !== 'RECEIPT') {
      throw new BadRequestException('销售订单只能创建收款记录');
    }
    if (dto.purchaseId && dto.type !== 'PAYMENT') {
      throw new BadRequestException('采购单只能创建付款记录');
    }
    const tenantId = this.prisma.requireTenantId();
    const amount = new Prisma.Decimal(dto.amount);
    return this.prisma.runInSerializableTransaction(async (tx) => {
      if (dto.orderId) {
        const order = await tx.order.findFirst({
          where: {
            tenantId,
            id: dto.orderId,
            deletedAt: null,
            status: { notIn: ['CANCELLED', 'REFUNDED'] },
          },
        });
        if (!order) throw new NotFoundException('可收款订单不存在');
        const active = await tx.payment.aggregate({
          where: {
            tenantId,
            orderId: dto.orderId,
            status: { in: ['PENDING', 'COMPLETED'] },
            deletedAt: null,
          },
          _sum: { amount: true },
        });
        if (new Prisma.Decimal(active._sum.amount ?? 0).add(amount).gt(order.payable)) {
          throw new BadRequestException('累计收款金额超过订单应付');
        }
      } else {
        const purchase = await tx.purchase.findFirst({
          where: { tenantId, id: dto.purchaseId!, deletedAt: null, status: { not: 'CANCELLED' } },
        });
        if (!purchase) throw new NotFoundException('可付款采购单不存在');
        const active = await tx.payment.aggregate({
          where: {
            tenantId,
            purchaseId: dto.purchaseId,
            status: { in: ['PENDING', 'COMPLETED'] },
            deletedAt: null,
          },
          _sum: { amount: true },
        });
        if (new Prisma.Decimal(active._sum.amount ?? 0).add(amount).gt(purchase.payable)) {
          throw new BadRequestException('累计付款金额超过采购应付');
        }
      }

      return tx.payment.create({
        data: {
          tenantId,
          ...dto,
          amount,
          outTradeNo: this.number('PAY'),
          callbackToken: randomBytes(24).toString('hex'),
          createdBy: userId,
        },
      });
    });
  }

  async completePayment(
    id: number,
    thirdTradeNo?: string,
    payload?: Record<string, unknown>,
  ) {
    const tenantId = this.prisma.requireTenantId();
    await this.prisma.runInSerializableTransaction(async (tx) => {
      const payment = await tx.payment.findFirst({ where: { tenantId, id, deletedAt: null } });
      if (!payment) throw new NotFoundException('支付记录不存在');
      if (payment.status === 'COMPLETED') return;
      const claimed = await tx.payment.updateMany({
        where: { tenantId, id, status: 'PENDING' },
        data: {
          status: 'COMPLETED',
          thirdTradeNo: thirdTradeNo?.trim(),
          thirdStatus: 'SUCCESS',
          notifyPayload: payload as any,
          notifyAt: new Date(),
          paidAt: new Date(),
        },
      });
      if (claimed.count !== 1) throw new BadRequestException('支付状态不可完成');

      if (payment.orderId) {
        const order = await tx.order.findFirst({ where: { tenantId, id: payment.orderId } });
        if (!order || order.paid.add(payment.amount).gt(order.payable)) {
          throw new BadRequestException('累计支付金额超过订单应付');
        }
        const paid = order.paid.add(payment.amount);
        await tx.order.update({
          where: { tenantId, id: order.id },
          data: {
            paid,
            payStatus: paid.eq(order.payable) ? 'PAID' : 'PARTIAL',
            payDate: new Date(),
          },
        });
      }
      if (payment.purchaseId) {
        const purchase = await tx.purchase.findFirst({
          where: { tenantId, id: payment.purchaseId },
        });
        if (!purchase || purchase.paid.add(payment.amount).gt(purchase.payable)) {
          throw new BadRequestException('累计支付金额超过采购应付');
        }
        await tx.purchase.update({
          where: { tenantId, id: payment.purchaseId },
          data: { paid: { increment: payment.amount } },
        });
      }
    });
    return { id, status: 'COMPLETED' };
  }

  async createRefund(dto: CreateRefundDto, userId: number) {
    const tenantId = this.prisma.requireTenantId();
    const amount = new Prisma.Decimal(dto.amount);
    const created = await this.prisma.runInSerializableTransaction(async (tx) => {
      const payment = await tx.payment.findFirst({
        where: { tenantId, id: dto.paymentId, status: 'COMPLETED', deletedAt: null },
      });
      if (!payment) throw new NotFoundException('可退款支付不存在');
      const allocated = await tx.paymentRefund.aggregate({
        where: {
          tenantId,
          paymentId: payment.id,
          status: { in: ['PROCESSING', 'SUCCESS'] },
        },
        _sum: { amount: true },
      });
      if (new Prisma.Decimal(allocated._sum.amount ?? 0).add(amount).gt(payment.amount)) {
        throw new BadRequestException('退款金额超过可退金额');
      }
      const refund = await tx.paymentRefund.create({
        data: {
          tenantId,
          refundNo: this.number('REF'),
          callbackToken: randomBytes(24).toString('hex'),
          paymentId: payment.id,
          orderId: payment.orderId,
          amount,
          reason: dto.reason?.trim(),
          createdBy: userId,
        },
      });
      if (payment.orderId) {
        await tx.order.updateMany({
          where: { tenantId, id: payment.orderId, payStatus: { in: ['PAID', 'PARTIAL'] } },
          data: { payStatus: 'REFUNDING' },
        });
      }
      return { refund, payment };
    });
    if (created.payment.method === 'WECHAT') return this.submitWechatRefund(created.refund.id);
    return created.refund;
  }

  async submitWechatRefund(id: number) {
    if (!this.wechatProvider) throw new ServiceUnavailableException('微信退款服务未启用');
    const refund = await this.prisma.paymentRefund.findFirst({
      where: this.prisma.withTenantWhere({ id, status: 'PROCESSING' }),
      include: { payment: true },
    });
    if (!refund) throw new NotFoundException('待提交微信退款不存在');
    if (refund.payment.method !== 'WECHAT' || refund.payment.status !== 'COMPLETED') {
      throw new BadRequestException('当前退款不是可提交的微信支付退款');
    }
    const response = await this.wechatProvider.createRefund({
      outTradeNo: refund.payment.outTradeNo,
      outRefundNo: refund.refundNo,
      totalAmount: refund.payment.amount,
      refundAmount: refund.amount,
      callbackToken: refund.callbackToken,
      reason: refund.reason ?? undefined,
    });
    await this.prisma.paymentRefund.updateMany({
      where: this.prisma.withTenantWhere({ id: refund.id, status: 'PROCESSING' }),
      data: { thirdRefundNo: response.refundId, thirdStatus: response.status },
    });
    if (response.status === 'SUCCESS') {
      await this.completeRefund(refund.id, response.refundId, { source: 'WECHAT_REFUND_RESPONSE', ...response });
      return this.prisma.paymentRefund.findFirst({ where: this.prisma.withTenantWhere({ id: refund.id }) });
    }
    if (response.status === 'CLOSED' || response.status === 'ABNORMAL') {
      await this.recordWechatRefundStatus(refund.id, response.status, { source: 'WECHAT_REFUND_RESPONSE', ...response });
    }
    return this.prisma.paymentRefund.findFirst({ where: this.prisma.withTenantWhere({ id: refund.id }) });
  }

  async recordWechatRefundStatus(id: number, status: 'PROCESSING' | 'CLOSED' | 'ABNORMAL', payload: Record<string, unknown>) {
    const tenantId = this.prisma.requireTenantId();
    await this.prisma.runInSerializableTransaction(async (tx) => {
      const refund = await tx.paymentRefund.findFirst({ where: { tenantId, id }, include: { payment: true } });
      if (!refund || refund.status === 'SUCCESS') return;
      await tx.paymentRefund.updateMany({
        where: { tenantId, id, status: refund.status },
        data: {
          status,
          thirdStatus: status,
          notifyPayload: payload as any,
          notifyAt: new Date(),
          ...(status === 'ABNORMAL' ? { failReason: '微信退款异常' } : {}),
        },
      });
      if (refund.orderId && (status === 'CLOSED' || status === 'ABNORMAL')) {
        const pending = await tx.paymentRefund.count({
          where: { tenantId, orderId: refund.orderId, status: 'PROCESSING', id: { not: id } },
        });
        if (pending === 0) {
          const order = await tx.order.findFirst({ where: { tenantId, id: refund.orderId } });
          if (order) await tx.order.update({
            where: { tenantId, id: order.id },
            data: { payStatus: order.paid.eq(order.payable) ? 'PAID' : order.paid.gt(0) ? 'PARTIAL' : 'UNPAID' },
          });
        }
      }
    });
    return { id, status };
  }

  async handleWechatRefundResource(token: string, resource: WechatRefundResource) {
    const refund = await this.prisma.paymentRefund.findFirst({
      where: this.prisma.withTenantWhere({ callbackToken: token }),
      include: { payment: true },
    });
    if (!refund) throw new NotFoundException('退款回调记录不存在');
    if (resource.out_refund_no !== refund.refundNo) throw new BadRequestException('微信退款回调单号不匹配');
    const expectedRefundFen = refund.amount.mul(100);
    const expectedTotalFen = refund.payment.amount.mul(100);
    if (!expectedRefundFen.isInteger() || !expectedTotalFen.isInteger()
      || resource.amount?.refund !== expectedRefundFen.toNumber()
      || resource.amount?.total !== expectedTotalFen.toNumber()) {
      throw new BadRequestException('微信退款回调金额不匹配');
    }
    const payload = resource as unknown as Record<string, unknown>;
    if (resource.refund_status === 'SUCCESS') {
      return this.completeRefundByToken(token, resource.refund_id, payload);
    }
    if (resource.refund_status === 'PROCESSING' || resource.refund_status === 'CLOSED' || resource.refund_status === 'ABNORMAL') {
      return this.recordWechatRefundStatus(refund.id, resource.refund_status, payload);
    }
    throw new BadRequestException('微信退款回调状态无效');
  }

  async completeRefund(
    id: number,
    thirdRefundNo?: string,
    payload?: Record<string, unknown>,
  ) {
    const tenantId = this.prisma.requireTenantId();
    await this.prisma.runInSerializableTransaction(async (tx) => {
      const refund = await tx.paymentRefund.findFirst({
        where: { tenantId, id },
        include: { payment: true },
      });
      if (!refund) throw new NotFoundException('退款记录不存在');
      if (refund.status === 'SUCCESS') return;
      const succeeded = await tx.paymentRefund.aggregate({
        where: { tenantId, paymentId: refund.paymentId, status: 'SUCCESS' },
        _sum: { amount: true },
      });
      if (new Prisma.Decimal(succeeded._sum.amount ?? 0).add(refund.amount).gt(refund.payment.amount)) {
        throw new BadRequestException('累计退款金额超过支付金额');
      }
      const claimed = await tx.paymentRefund.updateMany({
        where: { tenantId, id, status: 'PROCESSING' },
        data: {
          status: 'SUCCESS',
          thirdRefundNo: thirdRefundNo?.trim(),
          thirdStatus: 'SUCCESS',
          notifyPayload: payload as any,
          notifyAt: new Date(),
          successAt: new Date(),
        },
      });
      if (claimed.count !== 1) throw new BadRequestException('退款状态不可完成');

      if (refund.orderId) {
        const order = await tx.order.findFirst({ where: { tenantId, id: refund.orderId } });
        if (!order || order.paid.lt(refund.amount)) {
          throw new BadRequestException('订单已付金额不足以退款');
        }
        const paid = order.paid.sub(refund.amount);
        const pending = await tx.paymentRefund.count({
          where: {
            tenantId,
            orderId: refund.orderId,
            status: 'PROCESSING',
            id: { not: id },
          },
        });
        await tx.order.update({
          where: { tenantId, id: order.id },
          data: {
            paid,
            payStatus: pending > 0 ? 'REFUNDING' : paid.eq(0) ? 'REFUNDED' : 'PARTIAL',
            status: paid.eq(0) ? 'REFUNDED' : order.status,
          },
        });

        if (refund.payment.method === 'BALANCE') {
          const account = await tx.balanceAccount.findFirst({
            where: { tenantId, customerId: order.customerId },
          });
          if (!account) throw new NotFoundException('退款余额账户不存在');
          const operationKey = `balance-refund:${refund.id}`;
          const duplicate = await tx.balanceLog.findFirst({ where: { tenantId, operationKey } });
          if (!duplicate) {
            const after = account.availableBalance.add(refund.amount);
            const credited = await tx.balanceAccount.updateMany({
              where: { tenantId, id: account.id, availableBalance: account.availableBalance },
              data: {
                availableBalance: after,
                totalRefunded: { increment: refund.amount },
              },
            });
            if (credited.count !== 1) throw new BadRequestException('余额已被并发修改，请重试');
            await tx.balanceLog.create({
              data: {
                tenantId,
                accountId: account.id,
                customerId: order.customerId,
                operationKey,
                type: 'REFUND',
                changeAmount: refund.amount,
                balanceBefore: account.availableBalance,
                balanceAfter: after,
                bizType: 'PAYMENT_REFUND',
                bizId: refund.id,
              },
            });
          }
        }

        if (paid.eq(0)) {
          const couponReceives = await tx.couponReceive.findMany({
            where: { tenantId, orderId: order.id, status: 'USED' },
          });
          for (const receive of couponReceives) {
            const returned = await tx.couponReceive.updateMany({
              where: { tenantId, id: receive.id, orderId: order.id, status: 'USED' },
              data: { status: 'UNUSED', usedAt: null, orderId: null },
            });
            if (returned.count === 1) {
              await tx.coupon.updateMany({
                where: { tenantId, id: receive.couponId, usedCount: { gt: 0 } },
                data: { usedCount: { decrement: 1 } },
              });
            }
          }
        }
      }
      if (refund.payment.purchaseId) {
        const purchase = await tx.purchase.findFirst({
          where: { tenantId, id: refund.payment.purchaseId },
        });
        if (!purchase || purchase.paid.lt(refund.amount)) {
          throw new BadRequestException('采购已付金额不足以退款');
        }
        await tx.purchase.update({
          where: { tenantId, id: refund.payment.purchaseId },
          data: { paid: { decrement: refund.amount } },
        });
      }
    });
    return { id, status: 'SUCCESS' };
  }

  async completePaymentByToken(
    token: string,
    thirdTradeNo?: string,
    payload?: Record<string, unknown>,
  ) {
    const payment = await this.prisma.payment.findFirst({
      where: this.prisma.withTenantWhere({ callbackToken: token }),
    });
    if (!payment) throw new NotFoundException('支付回调记录不存在');
    return this.completePayment(payment.id, thirdTradeNo, payload);
  }

  async completeRefundByToken(
    token: string,
    thirdRefundNo?: string,
    payload?: Record<string, unknown>,
  ) {
    const refund = await this.prisma.paymentRefund.findFirst({
      where: this.prisma.withTenantWhere({ callbackToken: token }),
    });
    if (!refund) throw new NotFoundException('退款回调记录不存在');
    return this.completeRefund(refund.id, thirdRefundNo, payload);
  }

  listPrintTemplates() {
    return this.prisma.printTemplate.findMany({
      where: this.prisma.withTenantWhere({ deletedAt: null }),
      orderBy: [{ sort: 'asc' }, { id: 'desc' }],
    });
  }

  createPrintTemplate(dto: CreatePrintTemplateDto) {
    return this.prisma.printTemplate.create({ data: this.prisma.withTenantData(dto) });
  }

  async updatePrintTemplate(id: number, dto: UpdatePrintTemplateDto) {
    await this.requireActive('printTemplate', id, '打印模板不存在');
    return this.prisma.printTemplate.update({
      where: this.prisma.withTenantWhere({ id }),
      data: dto,
    });
  }

  deletePrintTemplate(id: number) {
    return this.softDelete('printTemplate', id, '打印模板不存在');
  }

  listPrinters() {
    return this.prisma.printer.findMany({
      where: this.prisma.withTenantWhere({ deletedAt: null }),
      orderBy: { id: 'desc' },
    });
  }

  createPrinter(dto: CreatePrinterDto) {
    return this.prisma.printer.create({ data: this.prisma.withTenantData(dto) });
  }

  async updatePrinter(id: number, dto: UpdatePrinterDto) {
    await this.requireActive('printer', id, '打印机不存在');
    return this.prisma.printer.update({
      where: this.prisma.withTenantWhere({ id }),
      data: dto,
    });
  }

  deletePrinter(id: number) {
    return this.softDelete('printer', id, '打印机不存在');
  }

  listPrinterConfigs() {
    return this.prisma.printerConfig.findMany({
      where: this.prisma.withTenantWhere({ deletedAt: null }),
      include: { printer: true, template: true },
      orderBy: { id: 'desc' },
    });
  }

  createPrinterConfig(dto: CreatePrinterConfigDto) {
    return this.prisma.printerConfig.create({ data: this.prisma.withTenantData(dto) });
  }

  async updatePrinterConfig(id: number, dto: UpdatePrinterConfigDto) {
    await this.requireActive('printerConfig', id, '打印配置不存在');
    return this.prisma.printerConfig.update({
      where: this.prisma.withTenantWhere({ id }),
      data: dto,
    });
  }

  deletePrinterConfig(id: number) {
    return this.softDelete('printerConfig', id, '打印配置不存在');
  }

  private async requireActive(
    delegate: 'printTemplate' | 'printer' | 'printerConfig',
    id: number,
    message: string,
  ) {
    const record = await (this.prisma[delegate] as any).findFirst({
      where: this.prisma.withTenantWhere({ id, deletedAt: null }),
      select: { id: true },
    });
    if (!record) throw new NotFoundException(message);
  }

  private async softDelete(
    delegate: 'printTemplate' | 'printer' | 'printerConfig',
    id: number,
    message: string,
  ) {
    const changed = await (this.prisma[delegate] as any).updateMany({
      where: this.prisma.withTenantWhere({ id, deletedAt: null }),
      data: { deletedAt: new Date() },
    });
    if (changed.count !== 1) throw new NotFoundException(message);
    return { id };
  }

  private async findOrThrow<T>(promise: Promise<T | null>, message: string): Promise<T> {
    const record = await promise;
    if (!record) throw new NotFoundException(message);
    return record;
  }

  private uniqueItems(ids: number[]) {
    if (!ids.length || new Set(ids).size !== ids.length) {
      throw new BadRequestException('单据明细不能为空且不能重复');
    }
  }

  private number(prefix: string) {
    return `${prefix}${new Date().toISOString().slice(0, 10).replaceAll('-', '')}${randomBytes(16).toString('hex').toUpperCase()}`;
  }
}
