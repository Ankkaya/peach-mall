import { BadRequestException, ForbiddenException, HttpException } from '@nestjs/common';
import { FrontendErrorLogService } from './frontend-error-log.service';

const event = {
  fingerprint: 'a'.repeat(64),
  message: 'render failed',
  stack: 'Error: render failed',
  route: '/dashboard',
  buildVersion: '1.2.3',
  browser: 'Chrome 120',
  requestId: 'request-1',
  traceId: 'a'.repeat(32),
  occurredAt: '2026-07-31T00:00:00.000Z',
};

describe('FrontendErrorLogService', () => {
  const tenantDelegate = { upsert: jest.fn().mockResolvedValue({ id: 1 }) };
  const tenantPrisma = { frontendErrorLog: tenantDelegate };
  const platformPrisma = { frontendErrorLog: { upsert: jest.fn().mockResolvedValue({ id: 2 }) } };
  const tenantContext = { getTenantId: jest.fn<number | undefined, []>(() => 7), run: jest.fn((_c, cb) => cb()) };
  const requestContext = { get: jest.fn(() => ({ userId: 9, username: 'admin' })) };
  const sanitizer = { sanitize: jest.fn((value) => value) };
  const metrics = { recordFrontendError: jest.fn() };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.OBSERVABILITY_FRONTEND_APP_IDS = 'tenant-admin,platform-admin';
    process.env.OBSERVABILITY_PLATFORM_APP_IDS = 'platform-admin';
    process.env.OBSERVABILITY_FRONTEND_ORIGINS = 'https://admin.example.com';
    process.env.OBSERVABILITY_FRONTEND_BUILDS = '1.2.3';
    process.env.FRONTEND_ERROR_RATE_LIMIT = '2';
  });

  function service() {
    return new FrontendErrorLogService(
      tenantPrisma as any,
      platformPrisma as any,
      tenantContext as any,
      requestContext as any,
      sanitizer as any,
      metrics as any,
    );
  }

  it('validates app, CORS, build and exact allowlisted payload before a tenant upsert', async () => {
    await service().ingest({
      appId: 'tenant-admin',
      origin: 'https://admin.example.com',
      ip: '203.0.113.7',
      rawBytes: Buffer.byteLength(JSON.stringify(event)),
      event,
    });

    expect(tenantDelegate.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { aggregationKey: expect.stringMatching(/^[a-f0-9]{64}$/) },
      update: expect.objectContaining({ occurrenceCount: { increment: 1 } }),
      create: expect.objectContaining({ tenantId: 7, fingerprint: event.fingerprint }),
    }));
    expect(platformPrisma.frontendErrorLog.upsert).not.toHaveBeenCalled();
    expect(metrics.recordFrontendError).toHaveBeenCalledWith({ kind: 'error' });
  });

  it('classifies a stable white-screen signal and remains fail-open when metrics fail', async () => {
    metrics.recordFrontendError.mockImplementationOnce(() => { throw new Error('metrics down'); });
    await expect(service().ingest({
      appId: 'tenant-admin',
      origin: 'https://admin.example.com',
      ip: '203.0.113.7',
      rawBytes: 100,
      event: { ...event, message: 'WhiteScreenError: application root remained empty after load' },
    })).resolves.toBeDefined();
    expect(metrics.recordFrontendError).toHaveBeenCalledWith({ kind: 'white_screen' });
  });

  it('uses the platform delegate for an allowlisted platform app', async () => {
    tenantContext.getTenantId.mockReturnValueOnce(undefined);
    await service().ingest({
      appId: 'platform-admin', origin: 'https://admin.example.com', ip: '203.0.113.7',
      rawBytes: 100, event,
    });
    expect(platformPrisma.frontendErrorLog.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ actorDomain: 'PLATFORM', tenantId: null }),
    }));
    expect(tenantDelegate.upsert).not.toHaveBeenCalled();
  });

  it('rejects unknown fields, oversized bodies, untrusted origins/apps/builds', async () => {
    const base = { appId: 'tenant-admin', origin: 'https://admin.example.com', ip: '1.1.1.1', rawBytes: 100, event };
    await expect(service().ingest({ ...base, event: { ...event, context: { arbitrary: true } } as any }))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service().ingest({ ...base, rawBytes: 32 * 1024 + 1 }))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service().ingest({ ...base, origin: 'https://evil.example' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(service().ingest({ ...base, appId: 'evil-app' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(service().ingest({ ...base, event: { ...event, buildVersion: '9.9.9' } }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('rate limits per IP and app independently', async () => {
    const input = { appId: 'tenant-admin', origin: 'https://admin.example.com', ip: '1.1.1.1', rawBytes: 100, event };
    const instance = service();
    await instance.ingest(input);
    await instance.ingest(input);
    await expect(instance.ingest(input)).rejects.toMatchObject({ status: 429 });
    await expect(instance.ingest({ ...input, ip: '2.2.2.2' })).resolves.toBeDefined();
  });

  it('does not cross-aggregate tenant, anonymous and build scopes', () => {
    const instance = service();
    expect(instance.aggregationKey('TENANT', 7, 'tenant-admin', '1.2.3', event.fingerprint))
      .not.toBe(instance.aggregationKey('TENANT', 8, 'tenant-admin', '1.2.3', event.fingerprint));
    expect(instance.aggregationKey('TENANT', 7, 'tenant-admin', '1.2.3', event.fingerprint))
      .not.toBe(instance.aggregationKey('ANONYMOUS', undefined, 'tenant-admin', '1.2.3', event.fingerprint));
    expect(instance.aggregationKey('TENANT', 7, 'tenant-admin', '1.2.3', event.fingerprint))
      .not.toBe(instance.aggregationKey('TENANT', 7, 'tenant-admin', '1.2.4', event.fingerprint));
  });
});
