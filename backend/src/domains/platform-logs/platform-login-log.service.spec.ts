import { LoginLogType } from '@prisma/client';
import { SensitiveDataSanitizer } from '@/common/observability/sensitive-data-sanitizer';
import { PlatformLoginLogService } from './platform-login-log.service';

describe('PlatformLoginLogService', () => {
  function createService(options?: { directFailure?: Error; fallbackFailure?: Error }) {
    const prisma = {
      platformLoginLog: {
        create: options?.directFailure
          ? jest.fn().mockRejectedValue(options.directFailure)
          : jest.fn().mockResolvedValue({ id: 1 }),
      },
    };
    const requestContext = {
      get: jest.fn().mockReturnValue({ requestId: 'platform-request', traceId: 'platform-trace' }),
    };
    const delivery = {
      enqueue: options?.fallbackFailure
        ? jest.fn().mockRejectedValue(options.fallbackFailure)
        : jest.fn().mockResolvedValue({ acceptedBy: 'postgresql' }),
    };
    const sanitizer = new SensitiveDataSanitizer();
    const metrics = { recordLoginSecurity: jest.fn() };
    const logger = { error: jest.fn() };
    const service = new PlatformLoginLogService(
      prisma as any,
      requestContext as any,
      delivery as any,
      sanitizer as any,
      metrics as any,
      logger as any,
    );
    return { service, prisma, delivery, metrics, logger };
  }

  it('writes platform success through PlatformPrismaService with correlation fields', async () => {
    const { service, prisma, metrics } = createService();

    await service.record({
      type: LoginLogType.LOGIN,
      platformUserId: 9,
      username: 'platform_admin',
      success: true,
      reasonCode: 'LOGIN_SUCCESS',
      ip: '203.0.113.10',
      userAgent: 'platform-agent',
    });

    expect(prisma.platformLoginLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        platformUserId: 9,
        actorDomain: 'PLATFORM',
        requestId: 'platform-request',
        traceId: 'platform-trace',
        type: LoginLogType.LOGIN,
        success: true,
      }),
    });
    expect(metrics.recordLoginSecurity).toHaveBeenCalledWith({
      type: LoginLogType.LOGIN,
      success: true,
      reasonCode: 'LOGIN_SUCCESS',
    });
  });

  it('keeps platform failures anonymous and omits a discovered user id', async () => {
    const { service, prisma } = createService();

    await service.record({
      type: LoginLogType.LOGIN,
      platformUserId: 9,
      username: 'platform_admin',
      success: false,
      reasonCode: 'ACCOUNT_DISABLED',
    });

    expect(prisma.platformLoginLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        platformUserId: undefined,
        actorDomain: 'ANONYMOUS',
        reasonCode: 'ACCOUNT_DISABLED',
      }),
    });
  });

  it('falls back durably with platform-login semantics and remains fail-open', async () => {
    const { service, delivery, logger } = createService({
      directFailure: new Error('direct failed'),
      fallbackFailure: new Error('fallback failed'),
    });
    logger.error.mockImplementation(() => { throw new Error('logger failed'); });

    await expect(service.record({
      type: LoginLogType.LOGOUT,
      platformUserId: 9,
      success: true,
      reasonCode: 'LOGOUT_SUCCESS',
    })).resolves.toBeUndefined();

    expect(delivery.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      actorDomain: 'PLATFORM',
      module: 'platform-login-security',
      semanticAction: 'LOGIN_SECURITY_FALLBACK',
      targetType: 'PlatformLoginLog',
    }));
  });
});
