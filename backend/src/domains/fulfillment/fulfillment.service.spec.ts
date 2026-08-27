import { Prisma } from '@prisma/client';
import { FulfillmentService } from './fulfillment.service';

describe('FulfillmentService transactional state machines', () => {
  function harness() {
    const tx: any = {
      order: {
        findFirst: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn(),
        create: jest.fn(async ({ data }) => ({ id: 10, ...data })),
      },
      orderItem: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      shipment: {
        findFirst: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn(async ({ data }) => ({ id: 20, ...data })),
      },
      saleReturn: {
        findFirst: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn(async ({ data }) => ({ id: 30, ...data })),
      },
      payment: {
        findFirst: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn(async ({ data }) => ({ id: 40, ...data })),
      },
      paymentRefund: {
        findFirst: jest.fn(),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }),
        count: jest.fn().mockResolvedValue(0),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn(async ({ data }) => ({ id: 50, ...data })),
      },
      purchase: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      couponReceive: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      coupon: { update: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      balanceAccount: {
        findFirst: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      balanceLog: {
        findFirst: jest.fn(),
        create: jest.fn(async ({ data }) => ({ id: 70, ...data })),
      },
      cart: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma: any = {
      requireTenantId: jest.fn(() => 7),
      runInSerializableTransaction: jest.fn(async (callback) => callback(tx)),
      withTenantWhere: jest.fn((where = {}) => ({ ...where, tenantId: 7 })),
      withTenantData: jest.fn((data) => ({ ...data, tenantId: 7 })),
      shipment: tx.shipment,
      saleReturn: tx.saleReturn,
      payment: tx.payment,
      paymentRefund: tx.paymentRefund,
    };
    const ledger = {
      reserve: jest.fn(),
      release: jest.fn(),
      apply: jest.fn().mockResolvedValue({ id: 1 }),
    };
    const wechatProvider = { createRefund: jest.fn() };
    return {
      service: new FulfillmentService(prisma, ledger as any, wechatProvider as any),
      prisma,
      tx,
      ledger,
      wechatProvider,
    };
  }

  it('confirms exactly once and reserves every item atomically', async () => {
    const { service, tx, ledger } = harness();
    tx.order.findFirst.mockResolvedValue({
      id: 10,
      items: [
        { skuId: 1, warehouseId: 2, quantity: 3 },
        { skuId: 4, warehouseId: 5, quantity: 6 },
      ],
    });

    await service.confirmOrder(10);
    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { tenantId: 7, id: 10, status: 'PENDING' },
      data: { status: 'CONFIRMED' },
    });
    expect(ledger.reserve).toHaveBeenCalledTimes(2);

    tx.order.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.confirmOrder(10)).rejects.toThrow('只有待处理订单可以确认');
    expect(ledger.reserve).toHaveBeenCalledTimes(2);
  });

  it('creates checkout, reserves stock and consumes a percentage coupon in one transaction', async () => {
    const { service, tx, ledger } = harness();
    tx.couponReceive.findFirst.mockResolvedValue({
      id: 80,
      couponId: 90,
      coupon: {
        id: 90,
        type: 'DISCOUNT',
        discountRate: 80,
        discountAmount: new Prisma.Decimal(0),
        maxDiscountAmount: null,
        thresholdAmount: new Prisma.Decimal(10),
        isEnabled: true,
        deletedAt: null,
      },
    });
    const created = await service.createMallOrder({
      customerId: 20,
      items: [{ skuId: 1, warehouseId: 2, quantity: 2, price: 50 }],
    }, 80, [30]);
    expect(created).toEqual(expect.objectContaining({
      discount: new Prisma.Decimal(20),
      payable: new Prisma.Decimal(80),
      status: 'CONFIRMED',
    }));
    expect(ledger.reserve).toHaveBeenCalledWith(tx, 7, 1, 2, 2);
    expect(tx.couponReceive.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.order.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        couponReceives: { connect: { tenantId_id: { tenantId: 7, id: 80 } } },
      }),
    }));
    expect(tx.cart.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ customerId: 20, id: { in: [30] } }),
    }));
  });

  it('releases confirmed reservations on cancellation and blocks orders with active shipments', async () => {
    const { service, tx, ledger } = harness();
    tx.order.findFirst.mockResolvedValue({
      id: 10,
      status: 'CONFIRMED',
      paid: new Prisma.Decimal(0),
      items: [{ skuId: 1, warehouseId: 2, quantity: 3 }],
    });
    await service.cancelOrder(10);
    expect(ledger.release).toHaveBeenCalledWith(tx, 7, 1, 2, 3);
    expect(tx.payment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ orderId: 10, status: 'PENDING' }),
      data: { status: 'CANCELLED', failReason: 'ORDER_CANCELLED' },
    }));

    tx.shipment.count.mockResolvedValueOnce(1);
    await expect(service.cancelOrder(10)).rejects.toThrow('存在未取消的发货单');
  });

  it('counts pending shipment allocations inside the serializable create transaction', async () => {
    const { service, tx } = harness();
    tx.order.findFirst.mockResolvedValue({
      id: 10,
      items: [{
        id: 11,
        skuId: 1,
        warehouseId: 2,
        quantity: 5,
        sku: { costPrice: new Prisma.Decimal(4) },
        shipmentItems: [{ quantity: 3, shipment: { status: 'PENDING', deletedAt: null } }],
      }],
    });
    await expect(service.createShipment({
      orderId: 10,
      warehouseId: 2,
      items: [{ orderItemId: 11, quantity: 3 }],
    }, 9)).rejects.toThrow('累计发货数量超过订单数量');
    expect(tx.shipment.create).not.toHaveBeenCalled();
  });

  it('ships once with reservation release, outbound ledger, and a bounded item increment', async () => {
    const { service, tx, ledger } = harness();
    tx.shipment.findFirst.mockResolvedValue({
      id: 20,
      shipmentNo: 'FH1',
      orderId: 10,
      items: [{
        id: 21,
        orderItemId: 11,
        skuId: 1,
        warehouseId: 2,
        quantity: 3,
        costSnapshot: new Prisma.Decimal(4),
        orderItem: { quantity: 5, shipped: 0 },
      }],
    });
    tx.orderItem.findMany.mockResolvedValue([{ quantity: 5, shipped: 3 }]);

    await service.ship(20, 9);
    expect(ledger.release).toHaveBeenCalledWith(tx, 7, 1, 2, 3);
    expect(ledger.apply).toHaveBeenCalledWith(tx, 7, expect.objectContaining({
      operationKey: 'shipment:20:21', type: 'OUT_SALE', quantity: -3,
    }));
    expect(tx.orderItem.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ shipped: { lte: 2 } }),
      data: { shipped: { increment: 3 } },
    }));

    tx.shipment.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.ship(20, 9)).rejects.toThrow('发货单已处理');
    expect(ledger.release).toHaveBeenCalledTimes(1);
  });

  it('restores sale-return stock using the shipment cost snapshot exactly once', async () => {
    const { service, tx, ledger } = harness();
    tx.saleReturn.findFirst.mockResolvedValue({
      id: 30,
      returnNo: 'XSTH1',
      warehouseId: 2,
      items: [{ id: 31, skuId: 1, quantity: 2, costSnapshot: new Prisma.Decimal('4.25') }],
    });
    await service.completeSaleReturn(30, 9);
    expect(ledger.apply).toHaveBeenCalledWith(tx, 7, expect.objectContaining({
      operationKey: 'sale-return:30:31',
      type: 'IN_SALE_RETURN',
      quantity: 2,
      unitCost: new Prisma.Decimal('4.25'),
    }));

    tx.saleReturn.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.completeSaleReturn(30, 9)).rejects.toThrow('销售退货已处理');
    expect(ledger.apply).toHaveBeenCalledTimes(1);
  });

  it('treats payment callback replay as success without applying money twice', async () => {
    const { service, tx } = harness();
    tx.payment.findFirst
      .mockResolvedValueOnce({ id: 40, status: 'PENDING', amount: new Prisma.Decimal(10), orderId: 10, purchaseId: null })
      .mockResolvedValueOnce({ id: 40, status: 'COMPLETED', amount: new Prisma.Decimal(10), orderId: 10, purchaseId: null });
    tx.order.findFirst.mockResolvedValue({ id: 10, paid: new Prisma.Decimal(0), payable: new Prisma.Decimal(10) });

    await service.completePayment(40, 'wx-1');
    await service.completePayment(40, 'wx-1');
    expect(tx.payment.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.order.update).toHaveBeenCalledTimes(1);
  });

  it('pays a mall order from balance exactly once and writes the debit ledger atomically', async () => {
    const { service, tx } = harness();
    tx.balanceLog.findFirst.mockResolvedValue(null);
    tx.order.findFirst.mockResolvedValue({
      id: 10,
      customerId: 20,
      type: 'MALL',
      status: 'CONFIRMED',
      payable: new Prisma.Decimal(30),
      paid: new Prisma.Decimal(0),
      items: [],
    });
    tx.balanceAccount.findFirst.mockResolvedValue({
      id: 70,
      customerId: 20,
      status: 'ACTIVE',
      availableBalance: new Prisma.Decimal(50),
    });

    const payment = await service.payMallOrderWithBalance(10, 20);
    expect(payment).toEqual(expect.objectContaining({ method: 'BALANCE', status: 'COMPLETED' }));
    expect(tx.balanceAccount.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ availableBalance: new Prisma.Decimal(20), totalConsumed: { increment: new Prisma.Decimal(30) } }),
    }));
    expect(tx.balanceLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ operationKey: 'mall-order-pay:10', type: 'CONSUME', changeAmount: new Prisma.Decimal(-30) }),
    }));
    expect(tx.order.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ paid: new Prisma.Decimal(30), payStatus: 'PAID' }),
    }));
  });

  it('credits a balance refund and returns the used coupon on a full refund', async () => {
    const { service, tx } = harness();
    tx.paymentRefund.findFirst.mockResolvedValue({
      id: 50,
      status: 'PROCESSING',
      amount: new Prisma.Decimal(30),
      orderId: 10,
      paymentId: 40,
      payment: { id: 40, amount: new Prisma.Decimal(30), method: 'BALANCE', purchaseId: null },
    });
    tx.order.findFirst.mockResolvedValue({ id: 10, customerId: 20, paid: new Prisma.Decimal(30), status: 'CONFIRMED' });
    tx.balanceAccount.findFirst.mockResolvedValue({ id: 70, availableBalance: new Prisma.Decimal(5) });
    tx.balanceLog.findFirst.mockResolvedValue(null);
    tx.couponReceive.findMany.mockResolvedValue([{ id: 80, couponId: 90 }]);

    await service.completeRefund(50, 'balance-refund-50');
    expect(tx.balanceAccount.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ availableBalance: new Prisma.Decimal(35), totalRefunded: { increment: new Prisma.Decimal(30) } }),
    }));
    expect(tx.balanceLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ operationKey: 'balance-refund:50', type: 'REFUND' }),
    }));
    expect(tx.couponReceive.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: 'UNUSED', usedAt: null, orderId: null },
    }));
  });

  it('reserves refundable amount during creation so processing refunds cannot exceed payment', async () => {
    const { service, tx } = harness();
    tx.payment.findFirst.mockResolvedValue({
      id: 40,
      status: 'COMPLETED',
      amount: new Prisma.Decimal(100),
      orderId: 10,
    });
    tx.paymentRefund.aggregate.mockResolvedValue({ _sum: { amount: new Prisma.Decimal(80) } });
    await expect(service.createRefund({ paymentId: 40, amount: 21 }, 9)).rejects.toThrow('退款金额超过可退金额');
    expect(tx.paymentRefund.create).not.toHaveBeenCalled();
  });

  it('treats refund replay as success and decrements purchase paid amount once', async () => {
    const { service, tx } = harness();
    tx.paymentRefund.findFirst
      .mockResolvedValueOnce({
        id: 50,
        status: 'PROCESSING',
        amount: new Prisma.Decimal(20),
        orderId: null,
        paymentId: 40,
        payment: { amount: new Prisma.Decimal(100), purchaseId: 60 },
      })
      .mockResolvedValueOnce({
        id: 50,
        status: 'SUCCESS',
        amount: new Prisma.Decimal(20),
        orderId: null,
        paymentId: 40,
        payment: { amount: new Prisma.Decimal(100), purchaseId: 60 },
      });
    tx.purchase.findFirst.mockResolvedValue({ paid: new Prisma.Decimal(50) });

    await service.completeRefund(50, 'wx-ref-1');
    await service.completeRefund(50, 'wx-ref-1');
    expect(tx.paymentRefund.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.purchase.update).toHaveBeenCalledTimes(1);
    expect(tx.purchase.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { paid: { decrement: new Prisma.Decimal(20) } },
    }));
  });

  it('submits a WeChat refund with the original payment total and persists provider state', async () => {
    const { service, tx, wechatProvider } = harness();
    const refund = {
      id: 50,
      refundNo: 'REF1',
      callbackToken: 'b'.repeat(48),
      status: 'PROCESSING',
      amount: new Prisma.Decimal('3.21'),
      reason: '用户申请',
      payment: {
        method: 'WECHAT', status: 'COMPLETED', outTradeNo: 'MPAY1', amount: new Prisma.Decimal('12.34'),
      },
    };
    tx.paymentRefund.findFirst.mockResolvedValue(refund);
    wechatProvider.createRefund.mockResolvedValue({ refundId: 'WXREF1', status: 'PROCESSING' });

    await service.submitWechatRefund(50);

    expect(wechatProvider.createRefund).toHaveBeenCalledWith({
      outTradeNo: 'MPAY1', outRefundNo: 'REF1', totalAmount: new Prisma.Decimal('12.34'),
      refundAmount: new Prisma.Decimal('3.21'), callbackToken: 'b'.repeat(48), reason: '用户申请',
    });
    expect(tx.paymentRefund.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { thirdRefundNo: 'WXREF1', thirdStatus: 'PROCESSING' },
    }));
  });

  it('validates WeChat refund callback numbers and amounts before completing it', async () => {
    const { service, tx } = harness();
    tx.paymentRefund.findFirst.mockResolvedValue({
      id: 50,
      refundNo: 'REF1',
      amount: new Prisma.Decimal('3.21'),
      payment: { amount: new Prisma.Decimal('12.34') },
    });
    const complete = jest.spyOn(service, 'completeRefundByToken').mockResolvedValue({ id: 50, status: 'SUCCESS' } as any);
    const token = 'b'.repeat(48);

    await service.handleWechatRefundResource(token, {
      out_refund_no: 'REF1', refund_id: 'WXREF1', refund_status: 'SUCCESS', amount: { refund: 321, total: 1234 },
    });
    expect(complete).toHaveBeenCalledWith(token, 'WXREF1', expect.objectContaining({ refund_status: 'SUCCESS' }));

    await expect(service.handleWechatRefundResource(token, {
      out_refund_no: 'REF1', refund_status: 'SUCCESS', amount: { refund: 320, total: 1234 },
    })).rejects.toThrow('回调金额不匹配');
  });
});
