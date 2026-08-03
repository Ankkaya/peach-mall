import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AccessLogInterceptor } from '@/common/observability/access-log.interceptor';
import { GlobalExceptionFilter } from '@/common/observability/global-exception.filter';
import { MinioModule } from '@/infrastructure/minio/minio.module';
import { PrismaModule } from '@/infrastructure/prisma/prisma.module';
import { AlertEventService } from './alert-event.service';
import { ApiAccessLogService } from './api-access-log.service';
import { ApiAccessPartitionService } from './api-access-partition.service';
import { ApiErrorLogService } from './api-error-log.service';
import { FrontendErrorController } from './frontend-error.controller';
import { FrontendErrorLogService } from './frontend-error-log.service';
import { FullSystemLogsController } from './full-system-logs.controller';
import { GrafanaWebhookController } from './grafana-webhook.controller';
import { JobExecutionLogService } from './job-execution-log.service';
import { LogArchiveDownloadController } from './log-archive-download.controller';
import { LogArchiveDownloadService } from './log-archive-download.service';
import { LogArchiveService } from './log-archive.service';
import { LogDownloadTokenService } from './log-download-token.service';
import { LogExportDownloadController } from './log-export-download.controller';
import { LogExportService } from './log-export.service';
import { LogRetentionScheduler } from './log-retention.scheduler';
import { LogRetentionService } from './log-retention.service';
import { SystemLogsCoreModule } from './system-logs-core.module';

@Module({
  imports: [SystemLogsCoreModule, PrismaModule, MinioModule],
  controllers: [
    FullSystemLogsController,
    FrontendErrorController,
    GrafanaWebhookController,
    LogExportDownloadController,
    LogArchiveDownloadController,
  ],
  providers: [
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
    { provide: APP_INTERCEPTOR, useClass: AccessLogInterceptor },
  ],
  exports: [
    SystemLogsCoreModule,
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
export class SystemLogsFullModule {}
