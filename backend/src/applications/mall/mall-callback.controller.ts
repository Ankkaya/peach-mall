import { BadRequestException, Body, Controller, Headers, Param, Post, Req } from '@nestjs/common';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { TenantLookupService } from '@/infrastructure/prisma/tenant-lookup.service';
import { PaymentCallbackVerifierService } from '@/domains/fulfillment/payment-callback-verifier.service';
import { MallService } from './mall.service';

@Controller('mall-callbacks')
export class MallCallbackController {
  constructor(private readonly lookup: TenantLookupService, private readonly context: TenantContextService, private readonly verifier: PaymentCallbackVerifierService, private readonly service: MallService) {}
  @Post('recharges/:token') async recharge(@Param('token') token: string, @Body() body: Record<string, unknown>, @Headers('x-payment-timestamp') timestamp?: string, @Headers('x-payment-signature') signature?: string) { const tenantId = await this.lookup.resolveRechargeCallbackTenantId(token); this.verifier.verify(tenantId, token, timestamp, signature, body); return this.context.run({ tenantId }, () => this.service.completeRechargeByToken(token, typeof body.thirdTradeNo === 'string' ? body.thirdTradeNo : undefined, body)); }
  @Post('wechat/payments/:token') async wechatPayment(@Req() req: any, @Param('token') token: string, @Headers('wechatpay-serial') serial?: string, @Headers('wechatpay-nonce') nonce?: string, @Headers('wechatpay-signature') signature?: string, @Headers('wechatpay-timestamp') timestamp?: string) {
    const tenantId = await this.lookup.resolvePaymentCallbackTenantId(token);
    if (!Buffer.isBuffer(req.rawBody)) throw new BadRequestException('微信支付回调缺少原始报文');
    const rawBody = req.rawBody.toString('utf8');
    return this.context.run({ tenantId }, () => this.service.handleWechatPaymentNotify(token, rawBody, { serial, nonce, signature, timestamp }));
  }
  @Post('wechat/recharges/:token') async wechatRecharge(@Req() req: any, @Param('token') token: string, @Headers('wechatpay-serial') serial?: string, @Headers('wechatpay-nonce') nonce?: string, @Headers('wechatpay-signature') signature?: string, @Headers('wechatpay-timestamp') timestamp?: string) {
    const tenantId = await this.lookup.resolveRechargeCallbackTenantId(token);
    if (!Buffer.isBuffer(req.rawBody)) throw new BadRequestException('微信支付回调缺少原始报文');
    const rawBody = req.rawBody.toString('utf8');
    return this.context.run({ tenantId }, () => this.service.handleWechatRechargeNotify(token, rawBody, { serial, nonce, signature, timestamp }));
  }
  @Post('wechat/refunds/:token') async wechatRefund(@Req() req: any, @Param('token') token: string, @Headers('wechatpay-serial') serial?: string, @Headers('wechatpay-nonce') nonce?: string, @Headers('wechatpay-signature') signature?: string, @Headers('wechatpay-timestamp') timestamp?: string) {
    const tenantId = await this.lookup.resolveRefundCallbackTenantId(token);
    if (!Buffer.isBuffer(req.rawBody)) throw new BadRequestException('微信退款回调缺少原始报文');
    const rawBody = req.rawBody.toString('utf8');
    return this.context.run({ tenantId }, () => this.service.handleWechatRefundNotify(token, rawBody, { serial, nonce, signature, timestamp }));
  }
}
