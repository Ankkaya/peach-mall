import { UnauthorizedException } from '@nestjs/common';
import { LoginLogType } from '@prisma/client';
import { PlatformAuthService } from './platform-auth.service';

describe('PlatformAuthService', () => {
  function createService() {
    const user = {
      id: 1,
      username: 'platform_admin',
      password: 'hashed-secret',
      name: '平台管理员',
      email: 'platform@example.com',
      isEnabled: true,
      isSuperAdmin: true,
      permissions: ['platform:*'],
      deletedAt: null,
    };
    const prisma = {
      platformUser: {
        findFirst: jest.fn().mockResolvedValue(user),
      },
    };
    const jwtService = {
      sign: jest.fn().mockReturnValue('platform-access-token'),
      decode: jest.fn().mockReturnValue({ exp: Math.floor(Date.now() / 1000) + 3600 }),
    };
    const redis = {
      setPlatformToken: jest.fn().mockResolvedValue(undefined),
      deletePlatformUserTokens: jest.fn().mockResolvedValue(undefined),
    };
    const cryptoKeys = {
      decryptLoginPayload: jest.fn().mockImplementation((cipher: string) => cipher),
    };
    const securityLogs = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new PlatformAuthService(
      prisma as any,
      jwtService as any,
      redis as any,
      cryptoKeys as any,
      securityLogs as any,
    );

    return { service, prisma, jwtService, redis, cryptoKeys, securityLogs };
  }

  it('decrypts password before bcrypt compare', async () => {
    const { service, cryptoKeys } = createService();
    const compareSpy = jest.spyOn(require('bcrypt'), 'compare').mockResolvedValue(true);

    await service.login({ username: 'platform_admin', password: 'encrypted-secret' });

    expect(cryptoKeys.decryptLoginPayload).toHaveBeenCalledWith('encrypted-secret');
    expect(compareSpy).toHaveBeenCalledWith('encrypted-secret', 'hashed-secret');

    compareSpy.mockRestore();
  });

  it('logs in an enabled platform user and caches the platform token', async () => {
    const { service, jwtService, redis, securityLogs } = createService();
    const compareSpy = jest.spyOn(require('bcrypt'), 'compare').mockResolvedValue(true);

    const result = await service.login(
      { username: 'platform_admin', password: 'secret' },
      '203.0.113.3',
      'platform-agent',
    );

    expect(result).toMatchObject({
      token: 'platform-access-token',
      user: {
        id: 1,
        username: 'platform_admin',
        isSuperAdmin: true,
      },
    });
    expect(jwtService.sign).toHaveBeenCalledWith({ sub: 1, platform: true });
    expect(redis.setPlatformToken).toHaveBeenCalledWith(
      1,
      'platform-access-token',
      expect.any(Number),
      'access',
    );
    expect(JSON.stringify(result)).not.toContain('hashed-secret');
    expect(securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      type: LoginLogType.LOGIN,
      platformUserId: 1,
      username: 'platform_admin',
      ip: '203.0.113.3',
      userAgent: 'platform-agent',
      success: true,
      reasonCode: 'LOGIN_SUCCESS',
    }));
    expect(JSON.stringify(securityLogs.record.mock.calls)).not.toContain('secret');
    expect(JSON.stringify(securityLogs.record.mock.calls)).not.toContain('platform-access-token');

    compareSpy.mockRestore();
  });

  it('rejects disabled platform users', async () => {
    const { service, prisma, securityLogs } = createService();
    prisma.platformUser.findFirst.mockResolvedValueOnce({
      id: 2,
      username: 'disabled',
      password: 'hashed-secret',
      isEnabled: false,
      isSuperAdmin: false,
      permissions: [],
      deletedAt: null,
    });
    const compareSpy = jest.spyOn(require('bcrypt'), 'compare').mockResolvedValue(true);

    await expect(service.login({ username: 'disabled', password: 'secret' }))
      .rejects.toThrow('用户名或密码错误');
    expect(securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      type: LoginLogType.LOGIN,
      username: 'disabled',
      success: false,
      reasonCode: 'ACCOUNT_DISABLED',
    }));
    expect(securityLogs.record).not.toHaveBeenCalledWith(expect.objectContaining({
      platformUserId: 2,
      success: false,
    }));
    compareSpy.mockRestore();
  });

  it('logs failed platform credentials with a generic error and no credential values', async () => {
    const { service, prisma, securityLogs } = createService();
    prisma.platformUser.findFirst.mockResolvedValueOnce(null);

    await expect(service.login({ username: 'missing', password: 'platform-password-canary' }))
      .rejects.toThrow('用户名或密码错误');

    expect(securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      type: LoginLogType.LOGIN,
      username: 'missing',
      success: false,
      reasonCode: 'INVALID_CREDENTIALS',
    }));
    expect(JSON.stringify(securityLogs.record.mock.calls)).not.toContain('platform-password-canary');
  });

  it('logs platform logout with safe request metadata', async () => {
    const { service, redis, securityLogs } = createService();

    await expect(service.logout(1, '203.0.113.4', 'platform-agent', 'platform_admin'))
      .resolves.toEqual({ success: true });

    expect(redis.deletePlatformUserTokens).toHaveBeenCalledWith(1);
    expect(securityLogs.record).toHaveBeenCalledWith(expect.objectContaining({
      type: LoginLogType.LOGOUT,
      platformUserId: 1,
      username: 'platform_admin',
      ip: '203.0.113.4',
      userAgent: 'platform-agent',
      success: true,
      reasonCode: 'LOGOUT_SUCCESS',
    }));
  });

  it('does not change platform authentication when logging unexpectedly rejects', async () => {
    const { service, securityLogs } = createService();
    securityLogs.record.mockRejectedValue(new Error('logging unavailable'));
    const compareSpy = jest.spyOn(require('bcrypt'), 'compare').mockResolvedValue(true);

    await expect(service.login({ username: 'platform_admin', password: 'secret' }))
      .resolves.toMatchObject({ token: 'platform-access-token' });
    compareSpy.mockRestore();
  });
});
