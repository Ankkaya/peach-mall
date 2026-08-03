import { Module } from '@nestjs/common';
import { PrismaModule } from '@/infrastructure/prisma/prisma.module';
import { LoginSecurityLogService } from './login-security-log.service';
import { SystemAuditLogsController } from './system-audit-logs.controller';
import { SystemLogsService } from './system-logs.service';

@Module({
  imports: [PrismaModule],
  controllers: [SystemAuditLogsController],
  providers: [SystemLogsService, LoginSecurityLogService],
  exports: [SystemLogsService, LoginSecurityLogService],
})
export class SystemLogsCoreModule {}
