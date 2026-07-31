import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { RequestContextMiddleware } from './request-context.middleware';
import { RequestContextService } from './request-context.service';
import { SensitiveDataSanitizer } from './sensitive-data-sanitizer';
import { StructuredLoggerService } from './structured-logger.service';
import { MetricsController } from './metrics.controller';
import {
  MetricsService,
  PROMETHEUS_REGISTRY,
} from './metrics.service';
import { Registry } from 'prom-client';
import { HttpMetricsInterceptor } from './http-metrics.interceptor';
import { RedisModule } from '@/infrastructure/redis/redis.module';
import { PrismaModule } from '@/infrastructure/prisma/prisma.module';
import { OperationLogInterceptor } from '../interceptors/operation-log.interceptor';
import { AuditEventFactory } from './audit/audit-event.factory';
import { JsonDiffService } from './audit/json-diff.service';
import { AuditDeliveryService } from './audit/audit-delivery.service';
import { AuditWorker } from './audit/audit.worker';
import { AuditOutboxService } from './audit/audit-outbox.service';
import { AuditOutboxDispatcher } from './audit/audit-outbox.dispatcher';

@Global()
@Module({
  imports: [RedisModule, PrismaModule],
  controllers: [MetricsController],
  providers: [
    RequestContextService,
    RequestContextMiddleware,
    SensitiveDataSanitizer,
    StructuredLoggerService,
    {
      provide: PROMETHEUS_REGISTRY,
      useFactory: () => new Registry(),
    },
    MetricsService,
    {
      provide: APP_INTERCEPTOR,
      useClass: HttpMetricsInterceptor,
    },
    JsonDiffService,
    AuditEventFactory,
    AuditWorker,
    AuditDeliveryService,
    AuditOutboxService,
    AuditOutboxDispatcher,
    {
      provide: APP_INTERCEPTOR,
      useClass: OperationLogInterceptor,
    },
  ],
  exports: [
    RequestContextService,
    RequestContextMiddleware,
    SensitiveDataSanitizer,
    StructuredLoggerService,
    MetricsService,
    PROMETHEUS_REGISTRY,
    JsonDiffService,
    AuditEventFactory,
    AuditDeliveryService,
    AuditOutboxService,
  ],
})
export class ObservabilityCoreModule {}
