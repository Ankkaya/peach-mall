import { BadRequestException, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { FulfillmentService } from '@/domains/fulfillment/fulfillment.service';
import { CustomerLoginDto, CustomerWechatLoginDto, AddressDto, CartItemDto, CouponExchangeDto, CouponUseDto, RechargeDto, CheckoutDto, CreateReviewDto, BalanceAdjustDto, ReviewAuditDto, ReviewReplyDto, PayMallOrderDto } from './mall.dto';
import { WechatProviderService, WechatNotifyHeaders, WechatRefundResource, WechatTransactionResource } from './wechat-provider.service';

@Injectable()
export class MallService {
  constructor(
    private readonly prisma: TenantPrismaService,
    private readonly jwt: JwtService,
    private readonly fulfillment: FulfillmentService,
    @Optional() private readonly wechatProvider?: WechatProviderService,
  ) {}

  products(keyword?: string) {
    return this.prisma.product.findMany({ where: this.prisma.withTenantWhere({ mallEnabled: true, isEnabled: true, deletedAt: null, ...(keyword ? { OR: [{ name: { contains: keyword, mode: 'insensitive' } }, { spuCode: { contains: keyword, mode: 'insensitive' } }] } : {}) }), include: { skus: { where: { status: 'ACTIVE', deletedAt: null }, include: { mallInfo: true } }, mallInfo: true, mallStat: true }, orderBy: { id: 'desc' } });
  }
  product(id: number) { return this.prisma.product.findFirst({ where: this.prisma.withTenantWhere({ id, mallEnabled: true, isEnabled: true, deletedAt: null }), include: { skus: { where: { status: 'ACTIVE', deletedAt: null }, include: { mallInfo: true, inventories: true } }, mallInfo: true, mallStat: true, reviews: { where: { status: 'APPROVED', deletedAt: null }, orderBy: { id: 'desc' }, take: 20 } } }); }
  categories() { return this.prisma.category.findMany({ where: this.prisma.withTenantWhere({ isEnabled: true, deletedAt: null }), orderBy: [{ sort: 'asc' }, { id: 'asc' }] }); }
  banners() { return this.prisma.banner.findMany({ where: this.prisma.withTenantWhere({ isEnabled: true, deletedAt: null }), orderBy: { sort: 'asc' } }); }
  hotSearches() { return this.prisma.mallHotSearchKeyword.findMany({ where: this.prisma.withTenantWhere({ isEnabled: true, deletedAt: null }), orderBy: [{ sort: 'asc' }, { searchCount: 'desc' }] }); }

  async login(dto: CustomerLoginDto) {
    const account = dto.account.trim();
    const customer = await this.prisma.customer.findFirst({ where: this.prisma.withTenantWhere({ OR: [{ code: account }, { phone: account }, { wechatOpenId: account }], deletedAt: null, isEnabled: true }) });
    if (!customer?.passwordHash || !(await bcrypt.compare(dto.password, customer.passwordHash))) throw new BadRequestException('账号或密码错误');
    return this.tokens(customer.id);
  }
  async wechatLogin(dto: CustomerWechatLoginDto) {
    const tenantId = this.prisma.requireTenantId();
    const code = dto.code.trim();
    if (!code || code.length > 128) throw new BadRequestException('微信授权码无效');
    if (!this.wechatProvider) throw new ServiceUnavailableException('微信登录服务未启用');
    const session = await this.wechatProvider.exchangeCode(code);
    const openId = session.openId;
    const unionId = session.unionId;
    if (!openId) throw new BadRequestException('微信授权失败，未获取到用户标识');

    // Do not filter disabled rows here. A disabled account must not cause a
    // second row to be created for the same WeChat identity.
    let customer = await this.prisma.customer.findFirst({ where: { tenantId, wechatOpenId: openId, deletedAt: null } });
    if (customer && !customer.isEnabled) throw new BadRequestException('客户账号已停用');
    if (!customer) {
      const suffix = randomBytes(6).toString('hex').toUpperCase();
      try {
        customer = await this.prisma.customer.create({ data: { tenantId, name: dto.nickname?.trim() || '微信客户', code: `WX${suffix}`, wechatOpenId: openId, wechatUnionId: unionId, isEnabled: true } });
      } catch (error) {
        // Two login requests can exchange the same code/identity together.
        // The unique tenant/openid constraint makes the loser re-read the
        // winner instead of creating a duplicate customer.
        if (!isPrismaUniqueViolation(error)) throw error;
        customer = await this.prisma.customer.findFirst({ where: { tenantId, wechatOpenId: openId, deletedAt: null, isEnabled: true } });
        if (!customer) throw new BadRequestException('微信客户创建冲突，请重试');
      }
    }
    if (customer && (unionId || dto.nickname?.trim()) && (customer.wechatUnionId !== unionId || (dto.nickname?.trim() && customer.name !== dto.nickname.trim()))) {
      customer = await this.prisma.customer.update({ where: { tenantId, id: customer.id }, data: { wechatUnionId: unionId || customer.wechatUnionId, ...(dto.nickname?.trim() ? { name: dto.nickname.trim() } : {}) } });
    }
    return this.tokens(customer.id);
  }
  async refresh(refreshToken: string) { try { const tenantId = this.prisma.requireTenantId(); const payload = this.jwt.verify<{ sub: number; tenantId: number; kind: string }>(refreshToken, { secret: process.env.CUSTOMER_JWT_REFRESH_SECRET || process.env.CUSTOMER_JWT_SECRET || process.env.JWT_SECRET || 'your-secret-key' }); if (payload.kind !== 'customer-refresh' || payload.tenantId !== tenantId) throw new Error(); const customer = await this.prisma.customer.findFirst({ where: this.prisma.withTenantWhere({ id: payload.sub, deletedAt: null, isEnabled: true }), select: { id: true } }); if (!customer) throw new Error(); return this.tokens(customer.id); } catch { throw new BadRequestException('刷新令牌无效或已过期'); } }
  private tokens(id: number) { const tenantId = this.prisma.requireTenantId(); const secret = process.env.CUSTOMER_JWT_SECRET || process.env.JWT_SECRET || 'your-secret-key'; const refreshSecret = process.env.CUSTOMER_JWT_REFRESH_SECRET || secret; return { token: this.jwt.sign({ sub: id, tenantId, kind: 'customer' }, { secret, expiresIn: (process.env.CUSTOMER_JWT_EXPIRES_IN || '2h') as any }), refreshToken: this.jwt.sign({ sub: id, tenantId, kind: 'customer-refresh', nonce: randomBytes(8).toString('hex') }, { secret: refreshSecret, expiresIn: (process.env.CUSTOMER_JWT_REFRESH_EXPIRES_IN || '30d') as any }) }; }

  addresses(customerId: number) { return this.prisma.customerAddress.findMany({ where: this.prisma.withTenantWhere({ customerId, deletedAt: null }), orderBy: [{ isDefault: 'desc' }, { sort: 'asc' }, { id: 'desc' }] }); }
  async addAddress(customerId: number, dto: AddressDto) { const tenantId = this.prisma.requireTenantId(); return this.prisma.runInSerializableTransaction(async tx => { if (dto.isDefault) await tx.customerAddress.updateMany({ where: { tenantId, customerId, deletedAt: null }, data: { isDefault: false } }); return tx.customerAddress.create({ data: { tenantId, customerId, ...dto } }); }); }
  async updateAddress(customerId: number, id: number, dto: AddressDto) { const tenantId = this.prisma.requireTenantId(); return this.prisma.runInSerializableTransaction(async tx => { const found = await tx.customerAddress.findFirst({ where: { tenantId, id, customerId, deletedAt: null } }); if (!found) throw new NotFoundException('地址不存在'); if (dto.isDefault) await tx.customerAddress.updateMany({ where: { tenantId, customerId, deletedAt: null, id: { not: id } }, data: { isDefault: false } }); return tx.customerAddress.update({ where: { tenantId, id }, data: dto }); }); }
  deleteAddress(customerId: number, id: number) { return this.prisma.customerAddress.updateMany({ where: this.prisma.withTenantWhere({ id, customerId, deletedAt: null }), data: { deletedAt: new Date() } }); }

  carts(customerId: number) { return this.prisma.cart.findMany({ where: this.prisma.withTenantWhere({ customerId }), include: { sku: { include: { product: true, mallInfo: true } } }, orderBy: { id: 'desc' } }); }
  async upsertCart(customerId: number, dto: CartItemDto) { const tenantId = this.prisma.requireTenantId(); const sku = await this.prisma.productSku.findFirst({ where: this.prisma.withTenantWhere({ id: dto.skuId, status: 'ACTIVE', deletedAt: null }), include: { product: true } }); if (!sku?.product.mallEnabled) throw new NotFoundException('商品不存在或未上架'); return this.prisma.cart.upsert({ where: { tenantId_customerId_skuId: { tenantId, customerId, skuId: dto.skuId } }, create: { tenantId, customerId, skuId: dto.skuId, quantity: dto.quantity, selected: dto.selected ?? true }, update: { quantity: dto.quantity, ...(dto.selected === undefined ? {} : { selected: dto.selected }) } }); }
  deleteCart(customerId: number, skuId: number) { return this.prisma.cart.deleteMany({ where: this.prisma.withTenantWhere({ customerId, skuId }) }); }
  favorites(customerId: number) { return this.prisma.favorite.findMany({ where: this.prisma.withTenantWhere({ customerId }), include: { product: { include: { mallInfo: true, skus: { where: { status: 'ACTIVE', deletedAt: null }, include: { mallInfo: true } } } } }, orderBy: { id: 'desc' } }); }
  async toggleFavorite(customerId: number, productId: number) { const tenantId = this.prisma.requireTenantId(); const existing = await this.prisma.favorite.findFirst({ where: this.prisma.withTenantWhere({ customerId, productId }) }); if (existing) { await this.prisma.favorite.delete({ where: { tenantId, id: existing.id } }); return { favorite: false }; } await this.prisma.favorite.create({ data: { tenantId, customerId, productId } }); return { favorite: true }; }
  async browse(customerId: number, productId: number) { const tenantId = this.prisma.requireTenantId(); return this.prisma.browseHistory.upsert({ where: { tenantId_customerId_productId: { tenantId, customerId, productId } }, create: { tenantId, customerId, productId }, update: { viewCount: { increment: 1 }, lastViewedAt: new Date() } }); }
  history(customerId: number) { return this.prisma.browseHistory.findMany({ where: this.prisma.withTenantWhere({ customerId }), include: { product: { include: { mallInfo: true, skus: { where: { status: 'ACTIVE', deletedAt: null }, include: { mallInfo: true } } } } }, orderBy: { lastViewedAt: 'desc' }, take: 100 }); }

  orders(customerId: number) { return this.prisma.order.findMany({ where: this.prisma.withTenantWhere({ customerId, type: 'MALL', deletedAt: null }), include: { items: { include: { sku: { include: { product: true } } } }, shipments: true, payments: true, saleReturns: true }, orderBy: { id: 'desc' } }); }
  order(customerId: number, id: number) { return this.prisma.order.findFirst({ where: this.prisma.withTenantWhere({ id, customerId, type: 'MALL', deletedAt: null }), include: { items: { include: { sku: { include: { product: true } } } }, shipments: { include: { items: true } }, payments: { include: { refunds: true } }, saleReturns: { include: { items: true } } } }); }
  async checkout(customerId: number, dto: CheckoutDto) {
    const cart = await this.prisma.cart.findMany({ where: this.prisma.withTenantWhere({ customerId, selected: true }), include: { sku: true } });
    if (!cart.length) throw new BadRequestException('购物车没有选中的商品');
    const address = dto.addressId ? await this.prisma.customerAddress.findFirst({ where: this.prisma.withTenantWhere({ id: dto.addressId, customerId, deletedAt: null }) }) : await this.prisma.customerAddress.findFirst({ where: this.prisma.withTenantWhere({ customerId, isDefault: true, deletedAt: null }) });
    if (!address) throw new BadRequestException('请先设置收货地址');
    const tenantId = this.prisma.requireTenantId();
    const stock = new Map<number, number>();
    for (const item of cart) {
      const warehouse = await this.prisma.inventory.findFirst({ where: { tenantId, skuId: item.skuId, available: { gte: item.quantity } }, orderBy: { available: 'desc' } });
      if (!warehouse) throw new BadRequestException('商品库存不足');
      stock.set(item.skuId, warehouse.warehouseId);
    }
    const orderInput = { customerId, customerAddressId: address.id, items: cart.map(item => ({ skuId: item.skuId, warehouseId: stock.get(item.skuId)!, quantity: item.quantity, price: Number(item.sku.salePrice) })), receiverName: address.receiverName, receiverPhone: address.receiverPhone, receiverAddress: address.address, remark: dto.remark };
    // The specialized path reserves stock, consumes a coupon, creates the
    // order and clears the cart in one serializable transaction. The fallback
    // keeps the service mock-compatible for older integrations; production
    // always uses FulfillmentService.createMallOrder.
    const order = typeof (this.fulfillment as any).createMallOrder === 'function'
      ? await (this.fulfillment as any).createMallOrder(orderInput, dto.couponReceiveId, cart.map((item) => item.id))
      : await this.fulfillment.createOrder(orderInput, undefined, 'MALL');
    if (typeof (this.fulfillment as any).createMallOrder !== 'function') await this.prisma.cart.updateMany({ where: this.prisma.withTenantWhere({ customerId, selected: true }), data: { selected: false } });
    return this.prisma.order.findFirst({ where: this.prisma.withTenantWhere({ id: order.id }), include: { items: true } });
  }

  async cancelMallOrder(customerId: number, orderId: number) {
    const order = await this.prisma.order.findFirst({
      where: this.prisma.withTenantWhere({ id: orderId, customerId, type: 'MALL', deletedAt: null }),
      select: { id: true },
    });
    if (!order) throw new NotFoundException('订单不存在');
    const pendingWechatPayments = await this.prisma.payment.findMany({
      where: this.prisma.withTenantWhere({ orderId: order.id, method: 'WECHAT', status: 'PENDING', deletedAt: null }),
      select: { outTradeNo: true, prepayId: true },
    });
    if (pendingWechatPayments.some(payment => payment.prepayId)) {
      if (!this.wechatProvider) throw new ServiceUnavailableException('微信支付服务未启用');
      for (const payment of pendingWechatPayments) {
        if (payment.prepayId) await this.wechatProvider.closeOrder(payment.outTradeNo);
      }
    }
    return this.fulfillment.cancelOrder(order.id);
  }
  completePaymentByToken(token: string, thirdTradeNo?: string, payload?: Record<string, unknown>) {
    return this.fulfillment.completePaymentByToken(token, thirdTradeNo, payload);
  }
  async receiveMallOrder(customerId: number, orderId: number) {
    const order = await this.prisma.order.findFirst({ where: this.prisma.withTenantWhere({ id: orderId, customerId, type: 'MALL', status: 'SHIPPED', deletedAt: null }), include: { shipments: true } });
    if (!order) throw new NotFoundException('待收货商城订单不存在');
    for (const shipment of order.shipments.filter((item) => item.status === 'SHIPPED' && !item.deletedAt)) await this.fulfillment.receiveShipment(shipment.id);
    return this.order(customerId, orderId);
  }

  async payOrder(customerId: number, orderId: number, dto: PayMallOrderDto) {
    if (dto.method === 'BALANCE') {
      const payment = await this.fulfillment.payMallOrderWithBalance(orderId, customerId);
      return { payment, payParameters: null };
    }
    if (!this.wechatProvider) throw new ServiceUnavailableException('微信支付服务未启用');
    const customer = await this.prisma.customer.findFirst({
      where: this.prisma.withTenantWhere({ id: customerId, isEnabled: true, deletedAt: null }),
    });
    if (!customer?.wechatOpenId) throw new BadRequestException('当前账号未绑定微信身份');
    const payment = await this.fulfillment.prepareMallWechatPayment(orderId, customerId);
    if (payment.prepayId) {
      return {
        payment,
        payParameters: await this.wechatProvider.createMiniProgramPayParameters(payment.prepayId),
      };
    }
    const created = await this.wechatProvider.createMiniProgramOrder({
      description: `商城订单${payment.outTradeNo}`,
      outTradeNo: payment.outTradeNo,
      amount: payment.amount,
      payerOpenId: customer.wechatOpenId,
      callbackToken: payment.callbackToken,
      callbackKind: 'payments',
    });
    await this.fulfillment.saveWechatPrepay(payment.id, created.prepayId);
    return {
      payment: { ...payment, prepayId: created.prepayId, tradeType: 'JSAPI' },
      payParameters: created.payParameters,
    };
  }

  async createReview(customerId: number, dto: CreateReviewDto) {
    const tenantId = this.prisma.requireTenantId();
    const item = await this.prisma.orderItem.findFirst({ where: { tenantId, id: dto.orderItemId }, include: { order: true, sku: { include: { product: true } }, reviews: true } });
    if (!item || item.order.customerId !== customerId || item.order.status !== 'COMPLETED' || item.shipped < item.quantity || item.reviews.length) throw new BadRequestException('该订单明细暂不可评价');
    const review = await this.prisma.review.create({ data: { tenantId, reviewNo: `REV${Date.now()}${randomBytes(8).toString('hex').toUpperCase()}`, orderId: item.orderId, orderItemId: item.id, productId: item.sku.productId, skuId: item.skuId, customerId, rating: dto.rating, content: dto.content?.trim(), images: dto.images ?? [], isAnonymous: dto.isAnonymous ?? false } });
    return review;
  }
  reviews(customerId: number) { return this.prisma.review.findMany({ where: this.prisma.withTenantWhere({ customerId, deletedAt: null }), include: { product: true, sku: true }, orderBy: { id: 'desc' } }); }

  adminReviews() { return this.prisma.review.findMany({ where: this.prisma.withTenantWhere({ deletedAt: null }), include: { customer: true, product: true, sku: true, order: true }, orderBy: { id: 'desc' } }); }
  async auditReview(id: number, dto: ReviewAuditDto) {
    const tenantId = this.prisma.requireTenantId();
    return this.prisma.runInSerializableTransaction(async (tx) => {
      const review = await tx.review.findFirst({ where: { tenantId, id, deletedAt: null } });
      if (!review) throw new NotFoundException('评价不存在');
      const updated = await tx.review.updateMany({ where: { tenantId, id, status: review.status }, data: { status: dto.status, reviewedAt: new Date() } });
      if (updated.count !== 1) throw new BadRequestException('评价状态已变化');
      await this.refreshReviewStat(tx, tenantId, review.productId);
      return { id, status: dto.status };
    });
  }
  async replyReview(id: number, dto: ReviewReplyDto) {
    const changed = await this.prisma.review.updateMany({ where: this.prisma.withTenantWhere({ id, deletedAt: null }), data: { replyContent: dto.content.trim(), replyAt: new Date() } });
    if (changed.count !== 1) throw new NotFoundException('评价不存在');
    return { id };
  }

  private async refreshReviewStat(tx: any, tenantId: number, productId: number) {
    const reviews = await tx.review.findMany({ where: { tenantId, productId, status: 'APPROVED', deletedAt: null }, select: { rating: true, images: true } });
    const totalCount = reviews.length;
    const goodCount = reviews.filter((review: any) => review.rating >= 4).length;
    const mediumCount = reviews.filter((review: any) => review.rating === 3).length;
    const badCount = reviews.filter((review: any) => review.rating <= 2).length;
    const withImageCount = reviews.filter((review: any) => Array.isArray(review.images) && review.images.length > 0).length;
    const avgRating = totalCount ? new Prisma.Decimal(reviews.reduce((sum: number, review: any) => sum + review.rating, 0)).div(totalCount) : new Prisma.Decimal(0);
    await tx.productReviewStat.upsert({ where: { tenantId_productId: { tenantId, productId } }, create: { tenantId, productId, totalCount, goodCount, mediumCount, badCount, withImageCount, avgRating }, update: { totalCount, goodCount, mediumCount, badCount, withImageCount, avgRating } });
  }

  coupons() { return this.prisma.coupon.findMany({ where: this.prisma.withTenantWhere({ isPublic: true, isEnabled: true, deletedAt: null }), orderBy: [{ sort: 'asc' }, { id: 'desc' }] }); }
  async claimCoupon(customerId: number, couponId: number) { const tenantId = this.prisma.requireTenantId(); return this.prisma.runInSerializableTransaction(async tx => { const now = new Date(); const coupon = await tx.coupon.findFirst({ where: { tenantId, id: couponId, isEnabled: true, deletedAt: null } }); if (!coupon || (coupon.claimStartTime && coupon.claimStartTime > now) || (coupon.claimEndTime && coupon.claimEndTime < now) || (coupon.totalCount !== null && coupon.receivedCount >= coupon.totalCount)) throw new BadRequestException('优惠券不可领取'); const count = await tx.couponReceive.count({ where: { tenantId, couponId, customerId, status: { in: ['UNUSED', 'USED'] } } }); if (count >= coupon.perLimit) throw new BadRequestException('已达到领取上限'); const claimed = await tx.coupon.updateMany({ where: { tenantId, id: couponId, receivedCount: coupon.receivedCount, ...(coupon.totalCount === null ? {} : { totalCount: { gt: coupon.receivedCount } }) }, data: { receivedCount: { increment: 1 } } }); if (claimed.count !== 1) throw new BadRequestException('优惠券库存不足，请重试'); return tx.couponReceive.create({ data: { tenantId, couponId, customerId, validFrom: coupon.startTime, validTo: coupon.endTime } }); }); }
  receives(customerId: number) { return this.prisma.couponReceive.findMany({ where: this.prisma.withTenantWhere({ customerId }), include: { coupon: true }, orderBy: { id: 'desc' } }); }
  async exchangeCoupon(customerId: number, dto: CouponExchangeDto) {
    const tenantId = this.prisma.requireTenantId();
    return this.prisma.runInSerializableTransaction(async (tx) => {
      const now = new Date();
      const code = await tx.couponExchangeCode.findFirst({ where: { tenantId, code: dto.code.trim(), status: 'UNUSED' }, include: { coupon: true } });
      if (!code || code.expiresAt && code.expiresAt < now || !code.coupon.isEnabled || code.coupon.deletedAt || code.coupon.startTime > now || code.coupon.endTime < now) throw new BadRequestException('兑换码无效');
      const count = await tx.couponReceive.count({ where: { tenantId, couponId: code.couponId, customerId, status: { in: ['UNUSED', 'USED'] } } });
      if (count >= code.coupon.perLimit) throw new BadRequestException('已达到领取上限');
      const received = await tx.coupon.updateMany({
        where: { tenantId, id: code.couponId, receivedCount: code.coupon.receivedCount, ...(code.coupon.totalCount === null ? {} : { totalCount: { gt: code.coupon.receivedCount } }) },
        data: { receivedCount: { increment: 1 } },
      });
      if (received.count !== 1) throw new BadRequestException('优惠券库存不足，请重试');
      const claimed = await tx.couponExchangeCode.updateMany({ where: { tenantId, id: code.id, status: 'UNUSED' }, data: { status: 'USED', customerId, usedAt: now } });
      if (claimed.count !== 1) throw new BadRequestException('兑换码已使用');
      return tx.couponReceive.create({ data: { tenantId, couponId: code.couponId, customerId, validFrom: code.coupon.startTime, validTo: code.coupon.endTime, source: 'EXCHANGE_CODE' } as any });
    });
  }
  async useCoupon(customerId: number, dto: CouponUseDto) {
    const tenantId = this.prisma.requireTenantId();
    return this.prisma.runInSerializableTransaction(async (tx) => {
      const now = new Date();
      const receive = await tx.couponReceive.findFirst({ where: { tenantId, id: dto.receiveId, customerId, status: 'UNUSED', validFrom: { lte: now }, validTo: { gte: now } } });
      if (!receive) throw new BadRequestException('优惠券不可核销');
      if (dto.orderId) {
        const order = await tx.order.findFirst({ where: { tenantId, id: dto.orderId, customerId, type: 'MALL', status: { notIn: ['CANCELLED', 'REFUNDED'] } } });
        if (!order) throw new BadRequestException('订单不存在');
        const alreadyUsed = await tx.couponReceive.count({ where: { tenantId, orderId: dto.orderId, status: 'USED', id: { not: dto.receiveId } } });
        if (alreadyUsed > 0) throw new BadRequestException('订单已使用优惠券');
      }
      const changed = await tx.couponReceive.updateMany({ where: { tenantId, id: dto.receiveId, customerId, status: 'UNUSED' }, data: { status: 'USED', usedAt: now, orderId: dto.orderId } as any });
      if (changed.count !== 1) throw new BadRequestException('优惠券已被使用');
      await tx.coupon.update({ where: { tenantId, id: receive.couponId }, data: { usedCount: { increment: 1 } } });
      return { id: dto.receiveId, status: 'USED' };
    });
  }
  async returnCoupon(customerId: number, receiveId: number, orderId?: number) {
    const tenantId = this.prisma.requireTenantId();
    return this.prisma.runInSerializableTransaction(async (tx) => {
      const receive = await tx.couponReceive.findFirst({ where: { tenantId, id: receiveId, customerId, status: 'USED', ...(orderId ? { orderId } : {}) } });
      if (!receive) throw new NotFoundException('已使用的优惠券不存在');
      const changed = await tx.couponReceive.updateMany({ where: { tenantId, id: receiveId, customerId, status: 'USED' }, data: { status: 'UNUSED', usedAt: null, orderId: null } });
      if (changed.count !== 1) throw new BadRequestException('优惠券状态已变化');
      await tx.coupon.updateMany({ where: { tenantId, id: receive.couponId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
      return { id: receiveId, status: 'UNUSED' };
    });
  }

  async balance(customerId: number) { let account = await this.prisma.balanceAccount.findFirst({ where: this.prisma.withTenantWhere({ customerId }) }); if (!account) account = await this.prisma.balanceAccount.create({ data: this.prisma.withTenantData({ customerId }) }); return account; }
  balanceLogs(customerId: number) { return this.prisma.balanceLog.findMany({ where: this.prisma.withTenantWhere({ customerId }), orderBy: { id: 'desc' } }); }
  async rechargeOptions(customerId: number) {
    const now = new Date();
    const [completedRechargeCount, packages] = await Promise.all([
      this.prisma.balanceRechargeOrder.count({ where: this.prisma.withTenantWhere({ customerId, status: 'COMPLETED', deletedAt: null }) }),
      this.prisma.mallRechargePackage.findMany({
        where: this.prisma.withTenantWhere({ isEnabled: true, deletedAt: null }),
        include: { activities: { include: { activity: true }, orderBy: [{ sort: 'asc' }, { id: 'asc' }] } },
        orderBy: [{ sort: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const availablePackages = packages.map((pkg: any) => ({
      ...pkg,
      activities: (pkg.activities ?? [])
        .filter((relation: any) => relation.isEnabled && this.isRechargeActivityAvailable(relation.activity, completedRechargeCount, now))
        .map((relation: any) => relation.activity),
    }));
    const activities = [...new Map(availablePackages.flatMap((pkg: any) => pkg.activities).map((activity: any) => [activity.id, activity])).values()];
    return { packages: availablePackages, activities };
  }
  async recharge(customerId: number, dto: RechargeDto) {
    if (!this.wechatProvider) throw new ServiceUnavailableException('微信支付服务未启用');
    if (dto.activityId && !dto.packageId) throw new BadRequestException('充值活动必须属于所选套餐');
    const tenantId = this.prisma.requireTenantId();
    const customer = await this.prisma.customer.findFirst({
      where: this.prisma.withTenantWhere({ id: customerId, isEnabled: true, deletedAt: null }),
    });
    if (!customer?.wechatOpenId) throw new BadRequestException('当前账号未绑定微信身份');
    const order = await this.prisma.runInSerializableTransaction(async tx => {
      const account = await tx.balanceAccount.upsert({
        where: { tenantId_customerId: { tenantId, customerId } },
        create: { tenantId, customerId },
        update: {},
      });
      if (account.status !== 'ACTIVE') throw new BadRequestException('余额账户已停用');
      let bonus = new Prisma.Decimal(0);
      let activity: any = null;
      if (dto.packageId) {
        const pkg = await tx.mallRechargePackage.findFirst({
          where: { tenantId, id: dto.packageId, isEnabled: true, deletedAt: null },
          include: { activities: { include: { activity: true }, orderBy: [{ sort: 'asc' }, { id: 'asc' }] } },
        });
        if (!pkg) throw new BadRequestException('充值套餐不存在');
        if (!new Prisma.Decimal(dto.amount).eq(pkg.rechargeAmount)) throw new BadRequestException('充值金额与套餐不一致');
        bonus = pkg.bonusAmount;
        const completedRechargeCount = await tx.balanceRechargeOrder.count({ where: { tenantId, customerId, status: 'COMPLETED', deletedAt: null } });
        const now = new Date();
        const available = (pkg.activities ?? []).filter((relation: any) => relation.isEnabled && this.isRechargeActivityAvailable(relation.activity, completedRechargeCount, now));
        const selected = dto.activityId ? available.find((relation: any) => relation.activityId === dto.activityId) : available[0];
        if (dto.activityId && !selected) throw new BadRequestException('当前充值活动不属于所选套餐或不可用');
        activity = selected?.activity ?? null;
        if (activity) bonus = bonus.add(activity.bonusAmount);
      }
      const rechargeNo = `BR${Date.now()}${randomBytes(10).toString('hex').toUpperCase()}`;
      return tx.balanceRechargeOrder.create({
        data: {
          tenantId,
          rechargeNo,
          outTradeNo: rechargeNo,
          callbackToken: randomBytes(24).toString('hex'),
          accountId: account.id,
          customerId,
          amount: new Prisma.Decimal(dto.amount),
          bonusAmount: bonus,
          packageId: dto.packageId,
          activityId: activity?.id,
          method: 'WECHAT',
          status: 'PENDING',
        },
      });
    });
    const created = await this.wechatProvider.createMiniProgramOrder({
      description: `余额充值${order.rechargeNo}`,
      outTradeNo: order.outTradeNo!,
      amount: order.amount,
      payerOpenId: customer.wechatOpenId,
      callbackToken: order.callbackToken,
      callbackKind: 'recharges',
    });
    await this.prisma.balanceRechargeOrder.update({
      where: { tenantId, id: order.id },
      data: { prepayId: created.prepayId },
    });
    return { ...order, prepayId: created.prepayId, payParameters: created.payParameters };
  }

  private isRechargeActivityAvailable(activity: any, completedRechargeCount: number, now: Date) {
    if (!activity || activity.deletedAt || !activity.isEnabled) return false;
    if (activity.firstRechargeOnly && completedRechargeCount > 0) return false;
    if (activity.startTime && new Date(activity.startTime).getTime() > now.getTime()) return false;
    if (activity.endTime && new Date(activity.endTime).getTime() < now.getTime()) return false;
    return true;
  }
  async completeRechargeByToken(token: string, thirdTradeNo?: string, payload?: Record<string, unknown>) { const tenantId = this.prisma.requireTenantId(); await this.prisma.runInSerializableTransaction(async tx => { const order = await tx.balanceRechargeOrder.findFirst({ where: { tenantId, callbackToken: token }, include: { account: true } }); if (!order) throw new NotFoundException('充值回调记录不存在'); if (order.status === 'COMPLETED') return; const now = new Date(); const claimed = await tx.balanceRechargeOrder.updateMany({ where: { tenantId, id: order.id, status: 'PENDING' }, data: { status: 'COMPLETED', thirdTradeNo: thirdTradeNo?.trim(), notifyPayload: payload as any, notifyAt: now, paidAt: now } as any }); if (claimed.count !== 1) throw new BadRequestException('充值状态不可完成'); const total = order.amount.add(order.bonusAmount); const account = await tx.balanceAccount.findFirst({ where: { tenantId, id: order.accountId } }); if (!account) throw new NotFoundException('余额账户不存在'); const after = account.availableBalance.add(total); const updated = await tx.balanceAccount.updateMany({ where: { tenantId, id: account.id, availableBalance: account.availableBalance }, data: { availableBalance: after, totalRecharged: { increment: order.amount } } }); if (updated.count !== 1) throw new BadRequestException('余额已被并发修改，请重试'); await tx.balanceLog.create({ data: { tenantId, accountId: account.id, customerId: order.customerId, operationKey: `recharge:${order.id}`, type: 'RECHARGE', changeAmount: total, balanceBefore: account.availableBalance, balanceAfter: after, bizType: 'BALANCE_RECHARGE', bizId: order.id } }); }); return { token, status: 'COMPLETED' }; }

  async handleWechatPaymentNotify(token: string, rawBody: string, headers: WechatNotifyHeaders) {
    if (!this.wechatProvider) throw new ServiceUnavailableException('微信支付服务未启用');
    const resource = await this.wechatProvider.verifyAndDecryptNotify(rawBody, headers);
    if (resource.trade_state !== 'SUCCESS') return { code: 'SUCCESS' };
    const payment = await this.prisma.payment.findFirst({
      where: this.prisma.withTenantWhere({ callbackToken: token, method: 'WECHAT', deletedAt: null }),
      include: { order: { include: { customer: true } } },
    });
    if (!payment) throw new NotFoundException('支付回调记录不存在');
    this.assertWechatResource(resource, payment.outTradeNo, payment.amount, payment.order?.customer.wechatOpenId);
    if (payment.status === 'CANCELLED') return { code: 'SUCCESS' };
    await this.fulfillment.completePaymentByToken(token, resource.transaction_id, resource as unknown as Record<string, unknown>);
    return { code: 'SUCCESS' };
  }

  async handleWechatRechargeNotify(token: string, rawBody: string, headers: WechatNotifyHeaders) {
    if (!this.wechatProvider) throw new ServiceUnavailableException('微信支付服务未启用');
    const resource = await this.wechatProvider.verifyAndDecryptNotify(rawBody, headers);
    if (resource.trade_state !== 'SUCCESS') return { code: 'SUCCESS' };
    const order = await this.prisma.balanceRechargeOrder.findFirst({
      where: this.prisma.withTenantWhere({ callbackToken: token, deletedAt: null }),
      include: { customer: true },
    });
    if (!order) throw new NotFoundException('充值回调记录不存在');
    this.assertWechatResource(resource, order.outTradeNo ?? order.rechargeNo, order.amount, order.customer.wechatOpenId);
    await this.completeRechargeByToken(token, resource.transaction_id, resource as unknown as Record<string, unknown>);
    return { code: 'SUCCESS' };
  }

  async handleWechatRefundNotify(token: string, rawBody: string, headers: WechatNotifyHeaders) {
    if (!this.wechatProvider) throw new ServiceUnavailableException('微信退款服务未启用');
    const resource = await this.wechatProvider.verifyAndDecryptNotify<WechatRefundResource>(rawBody, headers);
    await this.fulfillment.handleWechatRefundResource(token, resource);
    return { code: 'SUCCESS' };
  }

  private assertWechatResource(resource: WechatTransactionResource, outTradeNo: string, amount: Prisma.Decimal, openId?: string | null) {
    if (resource.out_trade_no !== outTradeNo) throw new BadRequestException('微信支付回调订单号不匹配');
    const expectedFen = amount.mul(100);
    if (!expectedFen.isInteger() || resource.amount?.total !== expectedFen.toNumber()) {
      throw new BadRequestException('微信支付回调金额不匹配');
    }
    if (openId && resource.payer?.openid !== openId) throw new BadRequestException('微信支付回调付款人不匹配');
  }

  async adjustBalance(dto: BalanceAdjustDto) {
    const tenantId = this.prisma.requireTenantId();
    const amount = new Prisma.Decimal(dto.amount);
    const operationKey = dto.operationKey.trim();
    if (amount.isZero()) throw new BadRequestException('余额调整金额不能为零');
    if (!operationKey) throw new BadRequestException('余额调整幂等键不能为空');
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException('余额调整原因不能为空');
    return this.prisma.runInSerializableTransaction(async (tx) => {
      const account = await tx.balanceAccount.findFirst({ where: { tenantId, customerId: dto.customerId } });
      if (!account) throw new NotFoundException('余额账户不存在');
      const existing = await tx.balanceLog.findFirst({ where: { tenantId, operationKey } });
      if (existing) {
        if (existing.customerId !== dto.customerId || !new Prisma.Decimal(existing.changeAmount).eq(amount) || existing.remark !== reason) {
          throw new BadRequestException('余额调整幂等键已被其他操作使用');
        }
        return existing;
      }
      const after = account.availableBalance.add(amount);
      if (after.lt(0)) throw new BadRequestException('余额不足');
      const changed = await tx.balanceAccount.updateMany({ where: { tenantId, id: account.id, availableBalance: account.availableBalance }, data: { availableBalance: after } });
      if (changed.count !== 1) throw new BadRequestException('余额已被并发修改，请重试');
      return tx.balanceLog.create({ data: { tenantId, accountId: account.id, customerId: dto.customerId, operationKey, type: amount.gt(0) ? 'ADJUST_INCREASE' : 'ADJUST_DECREASE', changeAmount: amount, balanceBefore: account.availableBalance, balanceAfter: after, bizType: 'ADMIN_ADJUST', bizId: null, remark: reason } });
    });
  }

}

function isPrismaUniqueViolation(error: unknown): boolean {
  return !!error && typeof error === 'object' && (error as { code?: string }).code === 'P2002';
}
