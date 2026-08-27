import { Module } from '@nestjs/common';
import { InventoryModule } from '@/domains/inventory/inventory.module';
import { FulfillmentController } from './fulfillment.controller';
import { PaymentCallbackController } from './payment-callback.controller';
import { FulfillmentService } from './fulfillment.service';
import { PaymentCallbackVerifierService } from './payment-callback-verifier.service';
import { SystemSettingsModule } from '@/domains/system-settings/system-settings.module';
import { WechatProviderService } from '@/applications/mall/wechat-provider.service';

@Module({ imports: [InventoryModule, SystemSettingsModule], controllers: [FulfillmentController, PaymentCallbackController], providers: [FulfillmentService, PaymentCallbackVerifierService, WechatProviderService], exports: [FulfillmentService, PaymentCallbackVerifierService, WechatProviderService] })
export class FulfillmentModule {}
