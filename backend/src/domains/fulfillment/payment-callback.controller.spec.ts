import { PaymentCallbackController } from './payment-callback.controller';

describe('PaymentCallbackController tenant restoration', () => {
  it('uses the callback-token lookup tenant and never a request tenant header', async () => {
    const lookup = { resolvePaymentCallbackTenantId: jest.fn().mockResolvedValue(7) };
    const context = {
      run: jest.fn(async (store, callback) => ({ store, result: await callback() })),
    };
    const service = { completePaymentByToken: jest.fn().mockResolvedValue({ status: 'COMPLETED' }) };
    const verifier = { verify: jest.fn() };
    const controller = new PaymentCallbackController(
      lookup as any,
      context as any,
      service as any,
      verifier as any,
    );

    const result = await controller.payment(
      'a'.repeat(48),
      { thirdTradeNo: 'wx-1' },
      '1800000000',
      'b'.repeat(64),
    );
    expect(context.run).toHaveBeenCalledWith({ tenantId: 7 }, expect.any(Function));
    expect(result).toEqual({ store: { tenantId: 7 }, result: { status: 'COMPLETED' } });
    expect(verifier.verify).toHaveBeenCalledWith(
      7,
      'a'.repeat(48),
      '1800000000',
      'b'.repeat(64),
      { thirdTradeNo: 'wx-1' },
    );
  });
});
