import { Module } from '@nestjs/common';
import { PrismaModule } from '@/infrastructure/prisma/prisma.module';
import { SystemLogsController } from './system-logs.controller';
import { SystemLogsService } from './system-logs.service';
import { LoginSecurityLogService } from './login-security-log.service';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AccessLogInterceptor } from '@/common/observability/access-log.interceptor';
import { GlobalExceptionFilter } from '@/common/observability/global-exception.filter';
import { ApiAccessLogService } from './api-access-log.service';
import { ApiErrorLogService } from './api-error-log.service';
import { FrontendErrorLogService } from './frontend-error-log.service';
import { JobExecutionLogService } from './job-execution-log.service';
import { AlertEventService } from './alert-event.service';
import { FrontendErrorController } from './frontend-error.controller';
import { GrafanaWebhookController } from './grafana-webhook.controller';

@Module({
  imports: [PrismaModule],
  controllers: [SystemLogsController, FrontendErrorController, GrafanaWebhookController],
  providers: [
    SystemLogsService,
    LoginSecurityLogService,
    ApiAccessLogService,
    ApiErrorLogService,
    FrontendErrorLogService,
    JobExecutionLogService,
    AlertEventService,
    GlobalExceptionFilter,
    {
      provide: APP_INTERCEPTOR,
      useClass: AccessLogInterceptor,
    },
  ],
  exports: [
    SystemLogsService,
    LoginSecurityLogService,
    ApiAccessLogService,
    ApiErrorLogService,
    FrontendErrorLogService,
    JobExecutionLogService,
    AlertEventService,
    GlobalExceptionFilter,
  ],
})
export class SystemLogsModule {}
