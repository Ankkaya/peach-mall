import { Module } from '@nestjs/common';
import { PrismaModule } from '@/infrastructure/prisma/prisma.module';
import { SystemLogsController } from './system-logs.controller';
import { SystemLogsService } from './system-logs.service';
import { LoginSecurityLogService } from './login-security-log.service';

@Module({
  imports: [PrismaModule],
  controllers: [SystemLogsController],
  providers: [SystemLogsService, LoginSecurityLogService],
  exports: [SystemLogsService, LoginSecurityLogService],
})
export class SystemLogsModule {}
