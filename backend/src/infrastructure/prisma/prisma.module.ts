import { Module, Global } from '@nestjs/common';
import { TenantModule } from '@/common/tenant/tenant.module';
import { PrismaService } from './prisma.service';
import { TenantPrismaService } from './tenant-prisma.service';
import { TenantRelationPolicy } from './tenant-relation-policy';
import { PlatformPrismaService } from './platform-prisma.service';

@Global()
@Module({
  imports: [TenantModule],
  providers: [
    PrismaService,
    TenantRelationPolicy,
    TenantPrismaService,
    PlatformPrismaService,
  ],
  exports: [TenantPrismaService, PlatformPrismaService],
})
export class PrismaModule {}
