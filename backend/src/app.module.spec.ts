import { Test } from '@nestjs/testing';
import { AppModule, optionalObservabilityImports } from './app.module';
import { ObservabilityHttpModule } from './common/observability/observability-http.module';
import { getObservabilityMode } from './common/observability/observability-mode';
import { GlobalExceptionFilter } from './common/observability/global-exception.filter';
import { ApiAccessLogService } from './domains/system-logs/api-access-log.service';
import { LogRetentionScheduler } from './domains/system-logs/log-retention.scheduler';

describe('AppModule', () => {
  const originalMode = process.env.OBSERVABILITY_MODE;

  beforeEach(() => {
    process.env.DATABASE_URL ||= 'postgresql://postgres:postgres@localhost:5432/platform_template_test';
    process.env.MINIO_SKIP_INIT = 'true';
    process.env.NODE_ENV = 'test';
  });

  afterEach(() => {
    if (originalMode === undefined) delete process.env.OBSERVABILITY_MODE;
    else process.env.OBSERVABILITY_MODE = originalMode;
  });

  it('registers HTTP observability only in full mode', () => {
    expect(optionalObservabilityImports('basic')).toEqual([]);
    expect(optionalObservabilityImports('full')).toEqual([ObservabilityHttpModule]);
  });

  it('compiles without undefined module imports', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const advancedProviders = [GlobalExceptionFilter, ApiAccessLogService, LogRetentionScheduler];
    for (const provider of advancedProviders) {
      if (getObservabilityMode() === 'full') {
        expect(moduleRef.get(provider, { strict: false })).toBeInstanceOf(provider);
      } else {
        expect(() => moduleRef.get(provider, { strict: false })).toThrow();
      }
    }

    await moduleRef.close();
  });
});
