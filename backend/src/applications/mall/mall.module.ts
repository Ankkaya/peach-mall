import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { MallController } from './mall.controller';
import { MallService } from './mall.service';
import { CustomerTokenGuard } from './customer-token.guard';
import { MallAdminController } from './mall-admin.controller';
import { FulfillmentModule } from '@/domains/fulfillment/fulfillment.module';
import { MallCallbackController } from './mall-callback.controller';

@Module({ imports: [JwtModule.register({}), FulfillmentModule], controllers: [MallController, MallAdminController, MallCallbackController], providers: [MallService, CustomerTokenGuard], exports: [MallService] })
export class MallModule {}
