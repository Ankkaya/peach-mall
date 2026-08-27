import { Prisma } from '@prisma/client';
import { MallService } from './mall.service';

describe('MallService customer and marketing invariants', () => {
  function harness() {
    const tx: any = {
      customerAddress: { updateMany: jest.fn(), create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      cart: { create: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
      order: { findFirst: jest.fn(), updateMany: jest.fn() },
      orderItem: { findFirst: jest.fn() },
      review: { findFirst: jest.fn(), updateMany: jest.fn(), findMany: jest.fn() },
      productReviewStat: { upsert: jest.fn() },
      coupon: { findFirst: jest.fn(), updateMany: jest.fn(), update: jest.fn() },
      couponReceive: { count: jest.fn(), create: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
      couponExchangeCode: { findFirst: jest.fn(), updateMany: jest.fn() },
      balanceAccount: { findFirst: jest.fn(), updateMany: jest.fn(), create: jest.fn(), upsert: jest.fn() },
      balanceRechargeOrder: { create: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn(), count: jest.fn() },
      balanceLog: { findFirst: jest.fn(), create: jest.fn() },
      mallRechargePackage: { findFirst: jest.fn(), findMany: jest.fn() },
    };
    const prisma: any = {
      requireTenantId: jest.fn(() => 7),
      runInSerializableTransaction: jest.fn(async (callback) => callback(tx)),
      withTenantWhere: jest.fn((where = {}) => ({ ...where, tenantId: 7 })),
      withTenantData: jest.fn((data) => ({ ...data, tenantId: 7 })),
      customer: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
      product: { findMany: jest.fn(), findFirst: jest.fn() },
      category: { findMany: jest.fn() },
      banner: { findMany: jest.fn() },
      mallHotSearchKeyword: { findMany: jest.fn() },
      customerAddress: tx.customerAddress,
      cart: tx.cart,
      inventory: { findFirst: jest.fn() },
      order: tx.order,
      orderItem: tx.orderItem,
      review: { findMany: jest.fn(), create: jest.fn() },
      productReviewStat: tx.productReviewStat,
      coupon: tx.coupon,
      couponReceive: tx.couponReceive,
      couponExchangeCode: tx.couponExchangeCode,
      balanceAccount: tx.balanceAccount,
      balanceLog: tx.balanceLog,
      balanceRechargeOrder: { ...tx.balanceRechargeOrder, update: jest.fn() },
      payment: { findFirst: jest.fn() },
    };
    const fulfillment = {
      createOrder: jest.fn(async (dto) => ({ id: 99, ...dto })),
      completePaymentByToken: jest.fn(),
      payMallOrderWithBalance: jest.fn(),
      prepareMallWechatPayment: jest.fn(),
      saveWechatPrepay: jest.fn(),
      handleWechatRefundResource: jest.fn(),
      cancelOrder: jest.fn(),
    };
    const jwt = { sign: jest.fn(() => 'token'), verify: jest.fn() };
    prisma.payment.findMany = jest.fn();
    const provider = { exchangeCode: jest.fn(), createMiniProgramOrder: jest.fn(), createMiniProgramPayParameters: jest.fn(), closeOrder: jest.fn(), verifyAndDecryptNotify: jest.fn() };
    return { service: new MallService(prisma, jwt as any, fulfillment as any, provider as any), prisma, tx, fulfillment, jwt, provider };
  }

  it('claims the same coupon only up to per-customer limit and uses a conditional stock update', async () => {
    const { service, tx } = harness();
    tx.coupon.findFirst.mockResolvedValue({ id: 1, perLimit: 1, receivedCount: 0, totalCount: 2, isEnabled: true, startTime: new Date(0), endTime: new Date(Date.now() + 10000) });
    tx.couponReceive.count.mockResolvedValue(0);
    tx.coupon.updateMany.mockResolvedValue({ count: 1 });
    tx.couponReceive.create.mockResolvedValue({ id: 10 });
    await service.claimCoupon(20, 1);
    expect(tx.coupon.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ receivedCount: 0, totalCount: { gt: 0 } }) }));

    tx.couponReceive.count.mockResolvedValue(1);
    await expect(service.claimCoupon(20, 1)).rejects.toThrow('已达到领取上限');
  });

  it('marks coupon use and increments usage in one serializable transaction', async () => {
    const { service, tx } = harness();
    tx.couponReceive.findFirst.mockResolvedValue({ id: 10, couponId: 1 });
    tx.order.findFirst.mockResolvedValue({ id: 99 });
    tx.couponReceive.updateMany.mockResolvedValue({ count: 1 });
    await service.useCoupon(20, { receiveId: 10, orderId: 99 });
    expect(tx.coupon.update).toHaveBeenCalledWith({ where: { tenantId: 7, id: 1 }, data: { usedCount: { increment: 1 } } });
    tx.couponReceive.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.useCoupon(20, { receiveId: 10 })).rejects.toThrow('优惠券已被使用');
  });

  it('creates a checkout order with a real tenant warehouse selected from stock', async () => {
    const { service, prisma, fulfillment } = harness();
    prisma.cart.findMany.mockResolvedValue([{ skuId: 2, quantity: 3, sku: { salePrice: new Prisma.Decimal(4) } }]);
    prisma.customerAddress.findFirst.mockResolvedValue({ receiverName: 'A', receiverPhone: '1', address: 'X' });
    prisma.inventory.findFirst.mockResolvedValue({ warehouseId: 8, available: 5 });
    prisma.order.findFirst.mockResolvedValue({ id: 99, items: [] });
    await service.checkout(20, {});
    expect(fulfillment.createOrder).toHaveBeenCalledWith(expect.objectContaining({ items: [{ skuId: 2, warehouseId: 8, quantity: 3, price: 4 }] }), undefined, 'MALL');
  });

  it('applies only an eligible activity belonging to the selected recharge package', async () => {
    const { service, prisma, tx, provider } = harness();
    prisma.customer.findFirst.mockResolvedValue({ id: 20, wechatOpenId: 'openid-20' });
    tx.balanceAccount.upsert.mockResolvedValue({ id: 30, status: 'ACTIVE' });
    tx.balanceRechargeOrder.count.mockResolvedValue(0);
    tx.mallRechargePackage.findFirst.mockResolvedValue({
      id: 3,
      rechargeAmount: new Prisma.Decimal(100),
      bonusAmount: new Prisma.Decimal(5),
      activities: [{
        activityId: 4,
        sort: 0,
        isEnabled: true,
        activity: { id: 4, bonusAmount: new Prisma.Decimal(10), isEnabled: true, firstRechargeOnly: true, startTime: null, endTime: null, deletedAt: null },
      }],
    });
    tx.balanceRechargeOrder.create.mockImplementation(async ({ data }) => ({ id: 40, ...data }));
    provider.createMiniProgramOrder.mockResolvedValue({ prepayId: 'prepay-40', payParameters: { package: 'prepay_id=prepay-40' } });

    await service.recharge(20, { amount: 100, packageId: 3, activityId: 4 });
    expect(tx.balanceRechargeOrder.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: 7,
      packageId: 3,
      activityId: 4,
      bonusAmount: new Prisma.Decimal(15),
    }) });

    await expect(service.recharge(20, { amount: 100, packageId: 3, activityId: 999 }))
      .rejects.toThrow('不属于所选套餐或不可用');
  });

      it('completes a balance recharge idempotently and writes an immutable balance log', async () => {
    const { service, tx } = harness();
    tx.balanceRechargeOrder.findFirst
      .mockResolvedValueOnce({ id: 40, customerId: 20, accountId: 30, status: 'PENDING', amount: new Prisma.Decimal(100), bonusAmount: new Prisma.Decimal(10), account: {} })
      .mockResolvedValueOnce({ id: 40, customerId: 20, accountId: 30, status: 'COMPLETED', amount: new Prisma.Decimal(100), bonusAmount: new Prisma.Decimal(10), account: {} });
    tx.balanceRechargeOrder.updateMany.mockResolvedValue({ count: 1 });
    tx.balanceAccount.findFirst.mockResolvedValue({ id: 30, availableBalance: new Prisma.Decimal(5) });
    tx.balanceAccount.updateMany.mockResolvedValue({ count: 1 });
    await service.completeRechargeByToken('a'.repeat(48), 'wx-1');
    await service.completeRechargeByToken('a'.repeat(48), 'wx-1');
    expect(tx.balanceRechargeOrder.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.balanceLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ operationKey: 'recharge:40', changeAmount: new Prisma.Decimal(110), balanceAfter: new Prisma.Decimal(115) }) }));
  });

  it('exchanges a server-side WeChat code and binds the resulting customer to the tenant', async () => {
    const { service, prisma, provider, jwt } = harness();
    provider.exchangeCode.mockResolvedValue({ openId: 'openid-1', unionId: 'union-1' });
    prisma.customer.findFirst.mockResolvedValue(null);
    prisma.customer.create.mockResolvedValue({ id: 20, name: '小程序用户', wechatOpenId: 'openid-1', wechatUnionId: 'union-1', isEnabled: true });
    await service.wechatLogin({ code: 'short-lived-code', nickname: '小程序用户' });
    expect(provider.exchangeCode).toHaveBeenCalledWith('short-lived-code');
    expect(prisma.customer.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tenantId: 7, wechatOpenId: 'openid-1' }) }));
    expect(jwt.sign).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 7, sub: 20, kind: 'customer' }), expect.anything());
  });

  it('makes balance adjustments idempotent and rejects an insufficient decrease', async () => {
    const { service, tx } = harness();
    tx.balanceAccount.findFirst.mockResolvedValue({ id: 30, availableBalance: new Prisma.Decimal(10) });
    tx.balanceLog.findFirst.mockResolvedValue(null);
    tx.balanceAccount.updateMany.mockResolvedValue({ count: 1 });
    tx.balanceLog.create.mockResolvedValue({ id: 50, customerId: 20, changeAmount: new Prisma.Decimal(5), remark: 'manual' });
    const first = await service.adjustBalance({ customerId: 20, amount: 5, reason: ' manual ', operationKey: 'adj-1' });
    expect(first).toEqual(expect.objectContaining({ id: 50 }));
    tx.balanceLog.findFirst.mockResolvedValue({ id: 50, customerId: 20, changeAmount: new Prisma.Decimal(5), remark: 'manual' });
    await expect(service.adjustBalance({ customerId: 20, amount: 5, reason: 'manual', operationKey: 'adj-1' })).resolves.toEqual(expect.objectContaining({ id: 50 }));
    tx.balanceAccount.findFirst.mockResolvedValue({ id: 30, availableBalance: new Prisma.Decimal(2) });
    tx.balanceLog.findFirst.mockResolvedValue(null);
    await expect(service.adjustBalance({ customerId: 20, amount: -3, reason: 'manual', operationKey: 'adj-2' })).rejects.toThrow('余额不足');
  });

  it('refreshes product review counters after moderation', async () => {
    const { service, tx } = harness();
    tx.review.findFirst.mockResolvedValue({ id: 12, productId: 3, status: 'PENDING' });
    tx.review.updateMany.mockResolvedValue({ count: 1 });
    tx.review.findMany.mockResolvedValue([{ rating: 5, images: [] }, { rating: 3, images: ['x'] }]);
    await service.auditReview(12, { status: 'APPROVED' });
    expect(tx.productReviewStat.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId_productId: { tenantId: 7, productId: 3 } },
      create: expect.objectContaining({ totalCount: 2, goodCount: 1, mediumCount: 1, withImageCount: 1 }),
    }));
  });

  it('validates WeChat callback order, amount and payer before completing payment', async () => {
    const { service, prisma, provider, fulfillment } = harness();
    provider.verifyAndDecryptNotify.mockResolvedValue({
      out_trade_no: 'MPAY1',
      transaction_id: 'WX1',
      trade_state: 'SUCCESS',
      amount: { total: 1234 },
      payer: { openid: 'openid-1' },
    });
    prisma.payment.findFirst.mockResolvedValue({
      outTradeNo: 'MPAY1',
      amount: new Prisma.Decimal('12.34'),
      order: { customer: { wechatOpenId: 'openid-1' } },
    });
    await service.handleWechatPaymentNotify('a'.repeat(48), '{}', {});
    expect(fulfillment.completePaymentByToken).toHaveBeenCalledWith('a'.repeat(48), 'WX1', expect.objectContaining({ trade_state: 'SUCCESS' }));

    provider.verifyAndDecryptNotify.mockResolvedValueOnce({
      out_trade_no: 'MPAY1', trade_state: 'SUCCESS', amount: { total: 1235 }, payer: { openid: 'openid-1' },
    });
    await expect(service.handleWechatPaymentNotify('a'.repeat(48), '{}', {})).rejects.toThrow('回调金额不匹配');
  });

  it('acknowledges a verified late callback for a cancelled payment without booking it', async () => {
    const { service, prisma, provider, fulfillment } = harness();
    provider.verifyAndDecryptNotify.mockResolvedValue({
      out_trade_no: 'MPAY1', transaction_id: 'WX1', trade_state: 'SUCCESS',
      amount: { total: 1234 }, payer: { openid: 'openid-1' },
    });
    prisma.payment.findFirst.mockResolvedValue({
      status: 'CANCELLED', outTradeNo: 'MPAY1', amount: new Prisma.Decimal('12.34'),
      order: { customer: { wechatOpenId: 'openid-1' } },
    });

    await expect(service.handleWechatPaymentNotify('a'.repeat(48), '{}', {})).resolves.toEqual({ code: 'SUCCESS' });
    expect(fulfillment.completePaymentByToken).not.toHaveBeenCalled();
  });

  it('decrypts a WeChat refund notification before handing it to fulfillment', async () => {
    const { service, provider, fulfillment } = harness();
    const resource = {
      out_refund_no: 'REF1', refund_id: 'WXREF1', refund_status: 'SUCCESS', amount: { refund: 321, total: 1234 },
    };
    provider.verifyAndDecryptNotify.mockResolvedValue(resource);

    await expect(service.handleWechatRefundNotify('b'.repeat(48), '{}', {})).resolves.toEqual({ code: 'SUCCESS' });
    expect(fulfillment.handleWechatRefundResource).toHaveBeenCalledWith('b'.repeat(48), resource);
  });

  it('reuses a saved prepay id without creating a second WeChat order', async () => {
    const { service, prisma, provider, fulfillment } = harness();
    prisma.customer.findFirst.mockResolvedValue({ id: 20, wechatOpenId: 'openid-1' });
    fulfillment.prepareMallWechatPayment.mockResolvedValue({ id: 40, prepayId: 'prepay-existing' });
    provider.createMiniProgramPayParameters.mockResolvedValue({ package: 'prepay_id=prepay-existing' });

    await expect(service.payOrder(20, 10, { method: 'WECHAT' })).resolves.toEqual(expect.objectContaining({
      payParameters: { package: 'prepay_id=prepay-existing' },
    }));
    expect(provider.createMiniProgramOrder).not.toHaveBeenCalled();
    expect(fulfillment.saveWechatPrepay).not.toHaveBeenCalled();
  });

  it('closes an issued WeChat prepay order before cancelling the local order', async () => {
    const { service, prisma, provider, fulfillment } = harness();
    prisma.order.findFirst.mockResolvedValue({ id: 10 });
    prisma.payment.findMany.mockResolvedValue([{ outTradeNo: 'MPAY1', prepayId: 'prepay-1' }]);
    fulfillment.cancelOrder.mockResolvedValue({ id: 10, status: 'CANCELLED' });

    await service.cancelMallOrder(20, 10);

    expect(provider.closeOrder).toHaveBeenCalledWith('MPAY1');
    expect(provider.closeOrder.mock.invocationCallOrder[0]).toBeLessThan(fulfillment.cancelOrder.mock.invocationCallOrder[0]);
  });
});
