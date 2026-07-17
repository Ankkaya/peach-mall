import { Global, Module } from '@nestjs/common';
import { TenantContextService } from './tenant-context.service';
import { TenantMiddleware } from './tenant.middleware';
import { TenancyConfigService } from './tenancy-config.service';

@Global()
@Module({
  providers: [TenancyConfigService, TenantContextService, TenantMiddleware],
  exports: [TenancyConfigService, TenantContextService, TenantMiddleware],
})
export class TenantModule {}
