import { Module } from '@nestjs/common';
import { PrismaModule } from '@/infrastructure/prisma/prisma.module';
import { PlatformLoginLogService } from './platform-login-log.service';

@Module({
  imports: [PrismaModule],
  providers: [PlatformLoginLogService],
  exports: [PlatformLoginLogService],
})
export class PlatformLogsModule {}
