import { LoginLogType } from '@prisma/client';
import { SensitiveDataSanitizer } from '@/common/observability/sensitive-data-sanitizer';
import { LoginSecurityLogService } from './login-security-log.service';

describe('LoginSecurityLogService', () => {
  function createService(options?: { tenantId?: number; directFailure?: Error; fallbackFailure?: Error }) {
    const prisma = {
      getTenantId: jest.fn().mockReturnValue(options?.tenantId),
      withTenantData: jest.fn((data) => ({ ...data, tenantId: options?.tenantId })),
      loginLog: {
        create: options?.directFailure
          ? jest.fn().mockRejectedValue(options.directFailure)
          : jest.fn().mockResolvedValue({ id: 1 }),
      },
    };
    const requestContext = {
      get: jest.fn().mockReturnValue({
        requestId: 'request-1',
        traceId: 'trace-1',
        actorDomain: 'ANONYMOUS',
      }),
    };
    const delivery = {
      enqueue: options?.fallbackFailure
        ? jest.fn().mockRejectedValue(options.fallbackFailure)
        : jest.fn().mockResolvedValue({ acceptedBy: 'redis' }),
    };
    const sanitizer = new SensitiveDataSanitizer();
    const metrics = { recordLoginSecurity: jest.fn() };
    const logger = { error: jest.fn() };
    const service = new LoginSecurityLogService(
      prisma as any,
      requestContext as any,
      delivery as any,
      sanitizer as any,
      metrics as any,
      logger as any,
    );
    return { service, prisma, delivery, metrics, logger };
  }

  it('writes a correlated successful tenant event without accepting credentials', async () => {
    const { service, prisma, delivery, metrics } = createService({ tenantId: 7 });

    await service.record({
      type: LoginLogType.LOGIN,
      userId: 21,
      username: 'admin',
      success: true,
      reasonCode: 'LOGIN_SUCCESS',
      ip: '203.0.113.7',
      userAgent: 'safe-agent',
    });

    expect(prisma.loginLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventId: expect.any(String),
        tenantId: 7,
        userId: 21,
        username: 'admin',
        actorDomain: 'TENANT',
        requestId: 'request-1',
        traceId: 'trace-1',
        type: LoginLogType.LOGIN,
        ip: '203.0.113.7',
        userAgent: 'safe-agent',
        success: true,
        reasonCode: 'LOGIN_SUCCESS',
      }),
    });
    expect(delivery.enqueue).not.toHaveBeenCalled();
    expect(metrics.recordLoginSecurity).toHaveBeenCalledWith({
      type: LoginLogType.LOGIN,
      success: true,
      reasonCode: 'LOGIN_SUCCESS',
    });
  });

  it('keeps failed known-tenant login actors anonymous', async () => {
    const { service, prisma } = createService({ tenantId: 7 });

    await service.record({
      type: LoginLogType.LOGIN,
      userId: 21,
      username: 'admin',
      success: false,
      reasonCode: 'INVALID_CREDENTIALS',
    });

    expect(prisma.loginLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 7,
        userId: undefined,
        actorDomain: 'ANONYMOUS',
        success: false,
      }),
    });
  });

  it('uses a bounded explicit durable fallback when the login table write fails', async () => {
    const { service, delivery } = createService({
      tenantId: 7,
      directFailure: new Error('postgres unavailable'),
    });

    await service.record({
      type: LoginLogType.LOGIN,
      username: 'admin',
      success: false,
      reasonCode: 'INVALID_CREDENTIALS',
      message: `Bearer secret-token ${'x'.repeat(20_000)}`,
      userAgent: `Cookie: refreshToken=secret ${'u'.repeat(4_000)}`,
    });

    expect(delivery.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      actorDomain: 'ANONYMOUS',
      tenantId: 7,
      module: 'login-security',
      semanticAction: 'LOGIN_SECURITY_FALLBACK',
      targetType: 'LoginLog',
      success: false,
      requestId: 'request-1',
    }));
    const serialized = JSON.stringify(delivery.enqueue.mock.calls);
    expect(serialized).not.toContain('secret-token');
    expect(serialized).not.toContain('refreshToken=secret');
    expect(Buffer.byteLength(serialized)).toBeLessThan(20_000);
  });

  it('routes invalid-tenant events only to anonymous durable fallback', async () => {
    const { service, prisma, delivery } = createService();

    await service.record({
      type: LoginLogType.RISK_REJECTED,
      username: 'unknown-user',
      success: false,
      reasonCode: 'INVALID_TENANT',
      ip: '203.0.113.9',
    });

    expect(prisma.loginLog.create).not.toHaveBeenCalled();
    expect(delivery.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      actorDomain: 'ANONYMOUS',
      tenantId: undefined,
      actorId: undefined,
      semanticAction: 'LOGIN_SECURITY_FALLBACK',
    }));
  });

  it('never changes the caller result when direct, fallback, and logger all fail', async () => {
    const { service, logger } = createService({
      tenantId: 7,
      directFailure: new Error('direct failed'),
      fallbackFailure: new Error('fallback failed'),
    });
    logger.error.mockImplementation(() => { throw new Error('logger failed'); });

    await expect(service.record({
      type: LoginLogType.LOGOUT,
      userId: 21,
      success: true,
      reasonCode: 'LOGOUT_SUCCESS',
    })).resolves.toBeUndefined();
  });
});
