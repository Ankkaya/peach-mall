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

@Global()
@Module({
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
  ],
  exports: [
    RequestContextService,
    RequestContextMiddleware,
    SensitiveDataSanitizer,
    StructuredLoggerService,
    MetricsService,
    PROMETHEUS_REGISTRY,
  ],
})
export class ObservabilityCoreModule {}
