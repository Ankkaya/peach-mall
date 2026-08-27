import { createCipheriv, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { WechatProviderService } from './wechat-provider.service';

describe('WechatProviderService', () => {
  const keys = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const apiV3Key = '12345678901234567890123456789012';
  const settings: any = {
    getMiniProgramAuthSetting: jest.fn(async () => ({ wechatAppId: 'wx-app', wechatAppSecret: 'app-secret' })),
    getWechatPaySetting: jest.fn(async () => ({
      mchId: '1900000001',
      mchSerialNo: 'ABC123',
      apiV3Key,
      notifyUrl: 'https://api.example.test/mall-callbacks',
      refundNotifyUrl: '',
      privateKey: keys.privateKey,
      platformPublicKey: keys.publicKey,
      platformCertPath: '',
    })),
  };
  const service = new WechatProviderService(settings);
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it('exchanges the short-lived client code server-side instead of trusting an openid', async () => {
    global.fetch = jest.fn(async () => new Response(JSON.stringify({ openid: 'openid-1', unionid: 'union-1' }), { status: 200 })) as any;
    await expect(service.exchangeCode('client-code')).resolves.toEqual({ openId: 'openid-1', unionId: 'union-1' });
    const url = new URL((global.fetch as jest.Mock).mock.calls[0][0]);
    expect(url.hostname).toBe('api.weixin.qq.com');
    expect(url.searchParams.get('js_code')).toBe('client-code');
    expect(url.searchParams.get('secret')).toBe('app-secret');
  });

  it('creates a signed JSAPI order with the callback token embedded in the trusted URL', async () => {
    global.fetch = jest.fn(async () => new Response(JSON.stringify({ prepay_id: 'prepay-1' }), { status: 200 })) as any;
    const result = await service.createMiniProgramOrder({
      description: '订单',
      outTradeNo: 'MPAY1',
      amount: new Prisma.Decimal('12.34'),
      payerOpenId: 'openid-1',
      callbackToken: 'a'.repeat(48),
    });
    expect(result.prepayId).toBe('prepay-1');
    expect(result.payParameters).toEqual(expect.objectContaining({ appId: 'wx-app', package: 'prepay_id=prepay-1', signType: 'RSA' }));
    const init = (global.fetch as jest.Mock).mock.calls[0][1];
    const body = JSON.parse(init.body);
    expect(body.amount.total).toBe(1234);
    expect(body.notify_url).toBe(`https://api.example.test/mall-callbacks/wechat/payments/${'a'.repeat(48)}`);
    expect(init.headers.authorization).toContain('WECHATPAY2-SHA256-RSA2048');
  });

  it('submits a signed API v3 refund with exact fen amounts and a trusted callback token', async () => {
    global.fetch = jest.fn(async () => new Response(JSON.stringify({
      refund_id: 'WXREF1', out_refund_no: 'REF1', status: 'PROCESSING',
    }), { status: 200 })) as any;

    await expect(service.createRefund({
      outTradeNo: 'MPAY1',
      outRefundNo: 'REF1',
      totalAmount: new Prisma.Decimal('12.34'),
      refundAmount: new Prisma.Decimal('3.21'),
      callbackToken: 'b'.repeat(48),
      reason: '用户申请',
    })).resolves.toEqual({ refundId: 'WXREF1', status: 'PROCESSING' });

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://api.mch.weixin.qq.com/v3/refund/domestic/refunds');
    const body = JSON.parse(init.body);
    expect(body).toEqual(expect.objectContaining({
      out_trade_no: 'MPAY1',
      out_refund_no: 'REF1',
      notify_url: `https://api.example.test/mall-callbacks/wechat/refunds/${'b'.repeat(48)}`,
      amount: { refund: 321, total: 1234, currency: 'CNY' },
    }));
    expect(init.headers.authorization).toContain('WECHATPAY2-SHA256-RSA2048');
  });

  it('closes a WeChat order with a signed merchant request', async () => {
    global.fetch = jest.fn(async () => new Response(null, { status: 204 })) as any;

    await service.closeOrder('MPAY/1');

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://api.mch.weixin.qq.com/v3/pay/transactions/out-trade-no/MPAY%2F1/close');
    expect(JSON.parse(init.body)).toEqual({ mchid: '1900000001' });
    expect(init.headers.authorization).toContain('WECHATPAY2-SHA256-RSA2048');
  });

  it('verifies and decrypts a WeChat API v3 notification', async () => {
    const resource = { out_trade_no: 'MPAY1', transaction_id: 'WX1', trade_state: 'SUCCESS', amount: { total: 1234 }, payer: { openid: 'openid-1' } };
    const nonce = randomBytes(12).toString('base64url').slice(0, 12);
    const associatedData = 'transaction';
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(apiV3Key), Buffer.from(nonce));
    cipher.setAAD(Buffer.from(associatedData));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(resource)), cipher.final(), cipher.getAuthTag()]);
    const rawBody = JSON.stringify({ resource: { associated_data: associatedData, nonce, ciphertext: encrypted.toString('base64') } });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const callbackNonce = 'callback-nonce';
    const signature = createSign('RSA-SHA256')
      .update(`${timestamp}\n${callbackNonce}\n${rawBody}\n`)
      .sign(keys.privateKey, 'base64');
    await expect(service.verifyAndDecryptNotify(rawBody, { timestamp, nonce: callbackNonce, signature }))
      .resolves.toEqual(resource);
  });
});
