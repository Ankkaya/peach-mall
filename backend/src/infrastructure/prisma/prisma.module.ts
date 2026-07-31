import { Module, Global } from '@nestjs/common';
import { TenantModule } from '@/common/tenant/tenant.module';
import { PrismaService } from './prisma.service';
import { TenantPrismaService } from './tenant-prisma.service';
import { TenantRelationPolicy } from './tenant-relation-policy';
import { PlatformPrismaService } from './platform-prisma.service';
import { TenantLookupService } from './tenant-lookup.service';
import { ObservabilityMaintenancePrismaService } from './observability-maintenance-prisma.service';

@Global()
@Module({
  imports: [TenantModule],
  providers: [
    PrismaService,
    TenantRelationPolicy,
    TenantPrismaService,
    PlatformPrismaService,
    TenantLookupService,
    ObservabilityMaintenancePrismaService,
  ],
  exports: [
    TenantPrismaService,
    PlatformPrismaService,
    TenantLookupService,
    ObservabilityMaintenancePrismaService,
  ],
})
export class PrismaModule {}
