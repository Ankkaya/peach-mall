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
import { MinioModule } from '@/infrastructure/minio/minio.module';
import { LogArchiveService } from './log-archive.service';
import { LogExportService } from './log-export.service';
import { ApiAccessPartitionService } from './api-access-partition.service';
import { LogRetentionService } from './log-retention.service';
import { LogRetentionScheduler } from './log-retention.scheduler';
import { LogExportDownloadController } from './log-export-download.controller';
import { LogDownloadTokenService } from './log-download-token.service';
import { LogArchiveDownloadService } from './log-archive-download.service';
import { LogArchiveDownloadController } from './log-archive-download.controller';

@Module({
  imports: [PrismaModule, MinioModule],
  controllers: [
    SystemLogsController,
    FrontendErrorController,
    GrafanaWebhookController,
    LogExportDownloadController,
    LogArchiveDownloadController,
  ],
  providers: [
    SystemLogsService,
    LoginSecurityLogService,
    ApiAccessLogService,
    ApiErrorLogService,
    FrontendErrorLogService,
    JobExecutionLogService,
    AlertEventService,
    LogArchiveService,
    LogExportService,
    LogDownloadTokenService,
    LogArchiveDownloadService,
    ApiAccessPartitionService,
    LogRetentionService,
    LogRetentionScheduler,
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
    LogArchiveService,
    LogExportService,
    LogArchiveDownloadService,
    GlobalExceptionFilter,
  ],
})
export class SystemLogsModule {}
