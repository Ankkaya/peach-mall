import { Global, Module } from '@nestjs/common';
import { RequestContextMiddleware } from './request-context.middleware';
import { RequestContextService } from './request-context.service';
import { SensitiveDataSanitizer } from './sensitive-data-sanitizer';
import { StructuredLoggerService } from './structured-logger.service';

@Global()
@Module({
  providers: [
    RequestContextService,
    RequestContextMiddleware,
    SensitiveDataSanitizer,
    StructuredLoggerService,
  ],
  exports: [
    RequestContextService,
    RequestContextMiddleware,
    SensitiveDataSanitizer,
    StructuredLoggerService,
  ],
})
export class ObservabilityCoreModule {}
