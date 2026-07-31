import { UnauthorizedException } from '@nestjs/common';
import { LoginLogType } from '@prisma/client';
import { AuthService } from './auth.service';

describe('AuthService refresh tokens', () => {
  const userWithRoles = {
    id: 1,
    username: 'admin',
    email: null,
    name: '管理员',
    avatarUrl: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    roles: [{ id: 1, name: '管理员', code: 'admin' }],
  };
  const loginUser = {
    ...userWithRoles,
    password: 'hashed-secret',
    isEnabled: true,
  };

  function createService() {
    const usersService = {
      create: jest.fn().mockResolvedValue(userWithRoles),
      findById: jest.fn().mockResolvedValue(userWithRoles),
      findByUsername: jest.fn().mockResolvedValue(loginUser),
      findForAuthentication: jest.fn().mockResolvedValue(loginUser),
    };
    const jwtService = {
      sign: jest.fn((payload: { sub: number }, options?: { secret?: string }) => {
        return options?.secret ? `refresh-${payload.sub}` : `access-${payload.sub}`;
      }),
      decode: jest.fn((token: string) => {
        return token.startsWith('refresh-')
          ? { exp: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60 }
          : { exp: Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60 };
      }),
      verifyAsync: jest.fn().mockResolvedValue({ sub: userWithRoles.id, tenantId: 1 }),
    };
    const prisma = {
      requireTenantId: jest.fn().mockReturnValue(1),
      withTenantData: jest.fn((data) => ({ ...data, tenantId: 1 })),
      loginLog: {
        create: jest.fn().mockResolvedValue({}),
      },
    };
    const cryptoKeys = {
      decryptLoginPayload: jest.fn().mockReturnValue('secret'),
    };
    const loginThrottle = {
      assertNotLocked: jest.fn().mockResolvedValue(undefined),
      recordFailure: jest.fn().mockResolvedValue(1),
      reset: jest.fn().mockResolvedValue(false),
      didTriggerLock: jest.fn((count: number) => count === 5),
    };
    const redis = {
      setToken: jest.fn().mockResolvedValue(undefined),
      validateToken: jest.fn().mockResolvedValue(true),
      deleteUserTokens: jest.fn().mockResolvedValue(undefined),
    };
    const tenantAccess = {
      assertTenantUsable: jest.fn().mockResolvedValue(undefined),
    };
    const tenancyConfig = { isSingle: jest.fn().mockReturnValue(false) };
    const tenantContext = {
      run: jest.fn((_context, callback) => callback()),
    };
    const tenantLookup = {
      resolveActiveTenantId: jest.fn().mockResolvedValue(1),
    };
    const securityLogs = {
      record: jest.fn().mockResolvedValue(undefined),
    };

    const service = new AuthService(
      usersService as any,
      jwtService as any,
      cryptoKeys as any,
      loginThrottle as any,
      prisma as any,
      redis as any,
      tenantAccess as any,
      tenancyConfig as any,
      tenantContext as any,
      tenantLookup as any,
      securityLogs as any,
    );

    return {
      service,
      usersService,
      jwtService,
      cryptoKeys,
      loginThrottle,
      prisma,
      redis,
      tenantAccess,
      tenantContext,
      tenantLookup,
      securityLogs,
    };
  }

  it('returns an access token and refresh token after registration', async () => {
    const { service, redis, securityLogs } = createService();

    const result = await service.register({
      username: 'admin',
      password: 'secret',
    });

    expect(result).toMatchObject({
      user: userWithRoles,
      token: 'access-1',
      refreshToken: 'refresh-1',
    });
    expect(redis.setToken).toHaveBeenNthCalledWith(1, 1, 1, 'access-1', expect.any(Number), 'access');
    expect(redis.setToken).toHaveBeenNthCalledWith(2, 1, 1, 'refresh-1', expect.any(Number), 'refresh');
    expect(securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      type: LoginLogType.REGISTER,
      userId: 1,
      username: 'admin',
      success: true,
      reasonCode: 'REGISTER_SUCCESS',
    }));
    expect(JSON.stringify(securityLogs.record.mock.calls)).not.toContain('secret');
  });

  it('returns the full user profile with roles after login', async () => {
    const {
      service,
      usersService,
      cryptoKeys,
      loginThrottle,
      securityLogs,
      tenantAccess,
    } = createService();
    const compareSpy = jest.spyOn(require('bcrypt'), 'compare').mockResolvedValue(true);

    const result = await service.login(
      { username: 'admin', password: 'encrypted-secret' },
      '127.0.0.1',
      'test-agent',
    );

    expect(loginThrottle.assertNotLocked).toHaveBeenCalledWith('admin', '127.0.0.1');
    expect(tenantAccess.assertTenantUsable).toHaveBeenCalledWith(1);
    expect(cryptoKeys.decryptLoginPayload).toHaveBeenCalledWith('encrypted-secret');
    expect(usersService.findForAuthentication).toHaveBeenCalledWith('admin');
    expect(compareSpy).toHaveBeenCalledWith('secret', 'hashed-secret');
    expect(usersService.findById).toHaveBeenCalledWith(userWithRoles.id);
    expect(loginThrottle.reset).toHaveBeenCalledWith('admin', '127.0.0.1');
    expect(result).toMatchObject({
      user: userWithRoles,
      token: 'access-1',
      refreshToken: 'refresh-1',
    });
    expect(securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      userId: userWithRoles.id,
      username: userWithRoles.username,
      type: LoginLogType.LOGIN,
      ip: '127.0.0.1',
      userAgent: 'test-agent',
      success: true,
      reasonCode: 'LOGIN_SUCCESS',
    }));
    expect(JSON.stringify(securityLogs.record.mock.calls)).not.toContain('encrypted-secret');
    expect(JSON.stringify(securityLogs.record.mock.calls)).not.toContain('access-1');

    compareSpy.mockRestore();
  });

  it('issues a new token pair and logs a successful refresh', async () => {
    const { service, usersService, securityLogs, redis, tenantAccess } = createService();

    const result = await service.refresh('valid-refresh-token', '127.0.0.1', 'test-agent');

    expect(redis.validateToken).toHaveBeenCalledWith(1, 1, 'valid-refresh-token', 'refresh');
    expect(tenantAccess.assertTenantUsable).toHaveBeenCalledWith(1);
    expect(usersService.findById).toHaveBeenCalledWith(userWithRoles.id);
    expect(result).toMatchObject({
      user: userWithRoles,
      token: 'access-1',
      refreshToken: 'refresh-1',
    });
    expect(securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      userId: userWithRoles.id,
      username: userWithRoles.username,
      type: LoginLogType.REFRESH,
      ip: '127.0.0.1',
      userAgent: 'test-agent',
      success: true,
      reasonCode: 'REFRESH_SUCCESS',
    }));
  });

  it('logs a failed refresh without exposing the token value', async () => {
    const { service, jwtService, securityLogs } = createService();
    jwtService.verifyAsync.mockRejectedValueOnce(new Error('expired token value'));

    await expect(service.refresh('expired-refresh-token', '127.0.0.1')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    expect(securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      type: LoginLogType.REFRESH,
      ip: '127.0.0.1',
      success: false,
      reasonCode: 'INVALID_REFRESH_TOKEN',
      message: '刷新令牌无效或已过期',
    }));
    expect(JSON.stringify(securityLogs.record.mock.calls)).not.toContain('expired-refresh-token');
  });

  it('rejects a refresh token when it is no longer cached in redis', async () => {
    const { service, redis, securityLogs } = createService();
    redis.validateToken.mockResolvedValueOnce(false);

    await expect(service.refresh('stale-refresh-token', '127.0.0.1')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    expect(securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      type: LoginLogType.REFRESH,
      ip: '127.0.0.1',
      success: false,
      reasonCode: 'INVALID_REFRESH_TOKEN',
    }));
  });

  it('clears cached tokens on logout', async () => {
    const { service, redis, securityLogs } = createService();

    await expect(service.logout(1, '127.0.0.1', 'test-agent', 'admin')).resolves.toEqual({ success: true });
    expect(redis.deleteUserTokens).toHaveBeenCalledWith(1, 1);
    expect(securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      type: LoginLogType.LOGOUT,
      userId: 1,
      username: 'admin',
      ip: '127.0.0.1',
      userAgent: 'test-agent',
      success: true,
      reasonCode: 'LOGOUT_SUCCESS',
    }));
  });

  it('logs generic failed credentials and a newly triggered lock without secret values', async () => {
    const { service, usersService, loginThrottle, securityLogs } = createService();
    usersService.findForAuthentication.mockResolvedValueOnce(null);
    loginThrottle.recordFailure.mockResolvedValueOnce(5);

    await expect(service.login({
      username: 'missing',
      password: 'encrypted-password-canary',
      tenantCode: 'acme',
    }, '203.0.113.1', 'agent')).rejects.toThrow('用户名或密码错误');

    expect(securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      type: LoginLogType.LOGIN,
      username: 'missing',
      success: false,
      reasonCode: 'INVALID_CREDENTIALS',
    }));
    expect(securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      type: LoginLogType.LOCK,
      username: 'missing',
      success: false,
      reasonCode: 'LOCK_THRESHOLD_REACHED',
    }));
    expect(JSON.stringify(securityLogs.record.mock.calls)).not.toContain('encrypted-password-canary');
  });

  it('logs disabled tenant accounts but preserves the generic authentication error', async () => {
    const { service, usersService, securityLogs } = createService();
    usersService.findForAuthentication.mockResolvedValueOnce({ ...loginUser, isEnabled: false });
    const compareSpy = jest.spyOn(require('bcrypt'), 'compare').mockResolvedValue(true);

    await expect(service.login({ username: 'admin', password: 'encrypted' }, '127.0.0.1'))
      .rejects.toThrow('用户名或密码错误');

    expect(securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      type: LoginLogType.LOGIN,
      username: 'admin',
      success: false,
      reasonCode: 'ACCOUNT_DISABLED',
    }));
    compareSpy.mockRestore();
  });

  it('logs active lock rejection and an unlock after successful authentication clears lock history', async () => {
    const locked = createService();
    locked.loginThrottle.assertNotLocked.mockRejectedValueOnce(
      new UnauthorizedException('登录尝试过于频繁'),
    );
    await expect(locked.service.login({ username: 'admin', password: 'encrypted' }, '127.0.0.1'))
      .rejects.toThrow('登录尝试过于频繁');
    expect(locked.securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      type: LoginLogType.LOCK,
      success: false,
      reasonCode: 'ACCOUNT_LOCKED',
    }));

    const unlocked = createService();
    unlocked.loginThrottle.reset.mockResolvedValueOnce(true);
    const compareSpy = jest.spyOn(require('bcrypt'), 'compare').mockResolvedValue(true);
    await unlocked.service.login({ username: 'admin', password: 'encrypted' }, '127.0.0.1');
    expect(unlocked.securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      type: LoginLogType.UNLOCK,
      userId: 1,
      success: true,
      reasonCode: 'LOCK_HISTORY_CLEARED',
    }));
    compareSpy.mockRestore();
  });

  it('records invalid tenant attempts anonymously and does not enter tenant context', async () => {
    const { service, tenantLookup, tenantContext, securityLogs } = createService();
    tenantLookup.resolveActiveTenantId.mockRejectedValueOnce(
      new UnauthorizedException('租户编码或账号密码错误'),
    );

    await expect(service.login({
      tenantCode: 'missing',
      username: 'admin',
      password: 'tenant-password-canary',
    }, '203.0.113.2', 'agent')).rejects.toThrow('租户编码或账号密码错误');

    expect(tenantContext.run).not.toHaveBeenCalled();
    expect(securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      type: LoginLogType.RISK_REJECTED,
      username: 'admin',
      success: false,
      reasonCode: 'INVALID_TENANT',
    }));
    expect(JSON.stringify(securityLogs.record.mock.calls)).not.toContain('missing');
    expect(JSON.stringify(securityLogs.record.mock.calls)).not.toContain('tenant-password-canary');
  });

  it('keeps authentication successful when the login logger unexpectedly rejects', async () => {
    const { service, securityLogs } = createService();
    securityLogs.record.mockRejectedValue(new Error('all logging failed'));
    const compareSpy = jest.spyOn(require('bcrypt'), 'compare').mockResolvedValue(true);

    await expect(service.login({ username: 'admin', password: 'encrypted' }))
      .resolves.toMatchObject({ token: 'access-1' });
    compareSpy.mockRestore();
  });
});
