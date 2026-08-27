import { BadRequestException } from '@nestjs/common';
import { MallCallbackController } from './mall-callback.controller';

describe('MallCallbackController', () => {
  const token = 'a'.repeat(48);

  function harness() {
    const lookup = {
      resolvePaymentCallbackTenantId: jest.fn().mockResolvedValue(7),
      resolveRechargeCallbackTenantId: jest.fn().mockResolvedValue(7),
      resolveRefundCallbackTenantId: jest.fn().mockResolvedValue(7),
    };
    const context = { run: jest.fn(async (_value, callback) => callback()) };
    const service = {
      completeRechargeByToken: jest.fn(),
      handleWechatPaymentNotify: jest.fn(),
      handleWechatRechargeNotify: jest.fn(),
      handleWechatRefundNotify: jest.fn(),
    };
    const verifier = { verify: jest.fn() };
    return {
      controller: new MallCallbackController(lookup as any, context as any, verifier as any, service as any),
      lookup,
      context,
      service,
    };
  }

  it('rejects a WeChat callback when the exact raw body is unavailable', async () => {
    const { controller, service } = harness();

    await expect(controller.wechatPayment({}, token)).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.wechatRecharge({}, token)).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.wechatRefund({}, token)).rejects.toBeInstanceOf(BadRequestException);
    expect(service.handleWechatPaymentNotify).not.toHaveBeenCalled();
    expect(service.handleWechatRechargeNotify).not.toHaveBeenCalled();
    expect(service.handleWechatRefundNotify).not.toHaveBeenCalled();
  });

  it('resolves the refund tenant before entering context with the verified raw payload', async () => {
    const { controller, lookup, context, service } = harness();
    service.handleWechatRefundNotify.mockResolvedValue({ code: 'SUCCESS' });
    const rawBody = Buffer.from('{"event_type":"REFUND.SUCCESS"}');

    await controller.wechatRefund({ rawBody }, token, 'serial', 'nonce', 'signature', '1700000000');

    expect(lookup.resolveRefundCallbackTenantId).toHaveBeenCalledWith(token);
    expect(context.run).toHaveBeenCalledWith({ tenantId: 7 }, expect.any(Function));
    expect(service.handleWechatRefundNotify).toHaveBeenCalledWith(token, rawBody.toString('utf8'), {
      serial: 'serial', nonce: 'nonce', signature: 'signature', timestamp: '1700000000',
    });
  });
});
