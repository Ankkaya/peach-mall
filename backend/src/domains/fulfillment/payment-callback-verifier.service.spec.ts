import { PaymentCallbackVerifierService, signPaymentCallbackForTest } from './payment-callback-verifier.service';

describe('PaymentCallbackVerifierService', () => {
  const service = new PaymentCallbackVerifierService();
  const secret = 'tenant-seven-payment-callback-secret-123456';
  const previous = process.env.PAYMENT_CALLBACK_SECRETS_JSON;

  beforeEach(() => {
    process.env.PAYMENT_CALLBACK_SECRETS_JSON = JSON.stringify({ 7: secret, 8: 'tenant-eight-payment-callback-secret-12345' });
    jest.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (previous === undefined) delete process.env.PAYMENT_CALLBACK_SECRETS_JSON;
    else process.env.PAYMENT_CALLBACK_SECRETS_JSON = previous;
  });

  it('accepts a canonical signed callback for the resolved tenant', () => {
    const body = { payload: { status: 'SUCCESS', amount: 10 }, thirdTradeNo: 'wx-1' };
    const timestamp = 1_800_000_000;
    const signature = signPaymentCallbackForTest(secret, 'a'.repeat(48), timestamp, body);
    expect(() => service.verify(7, 'a'.repeat(48), String(timestamp), signature, body)).not.toThrow();
  });

  it('rejects another tenant signature and stale callback replays', () => {
    const body = { thirdTradeNo: 'wx-1' };
    const timestamp = 1_800_000_000;
    const wrongTenant = signPaymentCallbackForTest('tenant-eight-payment-callback-secret-12345', 'a'.repeat(48), timestamp, body);
    expect(() => service.verify(7, 'a'.repeat(48), String(timestamp), wrongTenant, body)).toThrow('支付回调签名无效');

    const stale = timestamp - 301;
    const staleSignature = signPaymentCallbackForTest(secret, 'a'.repeat(48), stale, body);
    expect(() => service.verify(7, 'a'.repeat(48), String(stale), staleSignature, body)).toThrow('支付回调已过期');
  });
});
