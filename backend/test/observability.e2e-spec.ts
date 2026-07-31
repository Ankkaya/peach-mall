import { Controller, Get, INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { trace } from '@opentelemetry/api';
import request = require('supertest');
import { AccessLogInterceptor } from '../src/common/observability/access-log.interceptor';
import { GlobalExceptionFilter } from '../src/common/observability/global-exception.filter';
import { RequestContextMiddleware } from '../src/common/observability/request-context.middleware';
import { RequestContextService } from '../src/common/observability/request-context.service';
import { SensitiveDataSanitizer } from '../src/common/observability/sensitive-data-sanitizer';
import { StructuredLoggerService } from '../src/common/observability/structured-logger.service';
import { FrontendErrorLogService } from '../src/domains/system-logs/frontend-error-log.service';

@Controller()
class ControlledFailureController {
  @Get('controlled-error')
  fail(): never {
    throw new Error('controlled acceptance failure');
  }
}

describe('observability correlation acceptance', () => {
  let app: INestApplication;
  const requestId = 'acceptance.request-0001';
  const traceId = '0123456789abcdef0123456789abcdef';
  const spanId = '0123456789abcdef';
  const accessRows: unknown[] = [];
  const errorRows: unknown[] = [];
  const pinoRows: Array<{ level: string; fields: unknown; message?: string }> = [];
  const exportedSpans: Array<{ traceId: string; attributes: Record<string, unknown> }> = [];
  let getSpan: jest.SpyInstance;

  beforeEach(async () => {
    accessRows.length = 0;
    errorRows.length = 0;
    pinoRows.length = 0;
    exportedSpans.length = 0;
    const attributes: Record<string, unknown> = {};
    const exported = { traceId, attributes };
    exportedSpans.push(exported);
    getSpan = jest.spyOn(trace, 'getSpan').mockReturnValue({
      spanContext: () => ({ traceId, spanId, traceFlags: 1 }),
      setAttribute: (key: string, value: unknown) => {
        attributes[key] = value;
        return undefined;
      },
    } as any);

    const module = await Test.createTestingModule({
      controllers: [ControlledFailureController],
    }).compile();
    app = module.createNestApplication();

    const context = new RequestContextService();
    const sanitizer = new SensitiveDataSanitizer();
    const logger = new StructuredLoggerService(context, sanitizer);
    (logger as any).logger = Object.fromEntries(
      ['info', 'error', 'warn', 'debug', 'trace', 'fatal'].map((level) => [
        level,
        (fields: unknown, message?: string) => pinoRows.push({ level, fields, message }),
      ]),
    );
    const middleware = new RequestContextMiddleware(context);
    app.use((req: any, res: any, next: () => void) => middleware.use(req, res, next));
    app.useGlobalInterceptors(new AccessLogInterceptor(
      { enqueue: (row: unknown) => accessRows.push(row) } as any,
      context,
      sanitizer,
      logger,
      new Reflector(),
    ));
    app.useGlobalFilters(new GlobalExceptionFilter(
      { record: async (row: unknown) => { errorRows.push(row); } } as any,
      context,
      { recordError: jest.fn() } as any,
      logger,
    ));
    await app.init();
  });

  afterEach(async () => {
    getSpan.mockRestore();
    await app.close();
  });

  it('carries one known request ID through response, access, error, Pino, and trace export', async () => {
    const response = await request(app.getHttpServer())
      .get('/controlled-error')
      .set('X-Request-Id', requestId)
      .expect(500);

    expect(response.headers['x-request-id']).toBe(requestId);
    expect(response.body.requestId).toBe(requestId);
    expect(accessRows).toContainEqual(expect.objectContaining({ requestId, traceId, statusCode: 500 }));
    expect(errorRows).toContainEqual(expect.objectContaining({ requestId, traceId, statusCode: 500 }));
    expect(pinoRows.some((row) => JSON.stringify(row).includes(requestId))).toBe(true);
    expect(exportedSpans).toContainEqual(expect.objectContaining({
      traceId,
      attributes: expect.objectContaining({ 'request.id': requestId }),
    }));
  });
});

describe('frontend error aggregation acceptance', () => {
  it('increments one aggregate without persisting a bearer canary', async () => {
    process.env.OBSERVABILITY_FRONTEND_APP_IDS = 'tenant-admin';
    process.env.OBSERVABILITY_FRONTEND_ORIGINS = 'https://admin.example.test';
    const upsert = jest.fn().mockResolvedValue({ occurrenceCount: 2 });
    const context = { getTenantId: jest.fn(() => undefined), run: jest.fn() };
    const service = new FrontendErrorLogService(
      { frontendErrorLog: { upsert } } as any,
      { frontendErrorLog: { upsert } } as any,
      context as any,
      { get: jest.fn(() => ({ requestId: 'frontend-request' })) } as any,
      new SensitiveDataSanitizer(),
      { recordFrontendError: jest.fn() } as any,
    );
    const event = {
      fingerprint: 'a'.repeat(64),
      message: 'Browser failed with Bearer privacy-canary-token-123456789',
      buildVersion: '2026.07.31',
      occurredAt: '2026-07-31T00:00:00.000Z',
    };

    await service.ingest({
      appId: 'tenant-admin', origin: 'https://admin.example.test', ip: '192.0.2.1', rawBytes: 512, event,
    });
    await service.ingest({
      appId: 'tenant-admin', origin: 'https://admin.example.test', ip: '192.0.2.1', rawBytes: 512, event,
    });

    expect(upsert).toHaveBeenCalledTimes(2);
    expect(upsert.mock.calls[1][0].update.occurrenceCount).toEqual({ increment: 1 });
    expect(JSON.stringify(upsert.mock.calls)).not.toContain('privacy-canary-token-123456789');
  });
});
