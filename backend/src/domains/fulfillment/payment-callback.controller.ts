import { Body, Controller, Headers, Param, Post } from '@nestjs/common';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { TenantLookupService } from '@/infrastructure/prisma/tenant-lookup.service';
import { FulfillmentService } from './fulfillment.service';
import { CompletePaymentDto, CompleteRefundDto } from './dto/fulfillment.dto';
import { PaymentCallbackVerifierService } from './payment-callback-verifier.service';

@Controller('payment-callbacks')
export class PaymentCallbackController {
  constructor(private readonly lookup: TenantLookupService, private readonly context: TenantContextService, private readonly service: FulfillmentService, private readonly verifier: PaymentCallbackVerifierService) {}
  @Post('payments/:token') async payment(@Param('token') token: string, @Body() dto: CompletePaymentDto, @Headers('x-payment-timestamp') timestamp?: string, @Headers('x-payment-signature') signature?: string) { const tenantId = await this.lookup.resolvePaymentCallbackTenantId(token); this.verifier.verify(tenantId, token, timestamp, signature, dto as unknown as Record<string, unknown>); return this.context.run({ tenantId }, () => this.service.completePaymentByToken(token, dto.thirdTradeNo, dto.payload)); }
  @Post('refunds/:token') async refund(@Param('token') token: string, @Body() dto: CompleteRefundDto, @Headers('x-payment-timestamp') timestamp?: string, @Headers('x-payment-signature') signature?: string) { const tenantId = await this.lookup.resolveRefundCallbackTenantId(token); this.verifier.verify(tenantId, token, timestamp, signature, dto as unknown as Record<string, unknown>); return this.context.run({ tenantId }, () => this.service.completeRefundByToken(token, dto.thirdRefundNo, dto.payload)); }
}
