import { Module } from '@nestjs/common';
import { PrismaModule } from '@/infrastructure/prisma/prisma.module';
import { PlatformLoginLogService } from './platform-login-log.service';
import { PlatformPermissionsGuard } from '@/domains/platform-auth/guards/platform-permissions.guard';
import { PlatformLogsController } from './platform-logs.controller';
import { PlatformLogsService } from './platform-logs.service';

@Module({
  imports: [PrismaModule],
  controllers: [PlatformLogsController],
  providers: [PlatformLoginLogService, PlatformLogsService, PlatformPermissionsGuard],
  exports: [PlatformLoginLogService, PlatformLogsService],
})
export class PlatformLogsModule {}
