import { Module } from '@nestjs/common';
import { PrismaModule } from '@/infrastructure/prisma/prisma.module';
import { PlatformPermissionsGuard } from '@/domains/platform-auth/guards/platform-permissions.guard';
import { SystemLogsCoreModule } from '@/domains/system-logs/system-logs-core.module';
import { PlatformAuditLogsController } from './platform-audit-logs.controller';
import { PlatformLoginLogService } from './platform-login-log.service';
import { PlatformLogsService } from './platform-logs.service';

@Module({
  imports: [PrismaModule, SystemLogsCoreModule],
  controllers: [PlatformAuditLogsController],
  providers: [PlatformLoginLogService, PlatformLogsService, PlatformPermissionsGuard],
  exports: [PlatformLoginLogService, PlatformLogsService],
})
export class PlatformLogsCoreModule {}
