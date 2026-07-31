import { RequestMethod, UnauthorizedException } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { PLATFORM_PERMISSIONS_KEY } from '@/domains/platform-auth/decorators/platform-permissions.decorator';
import { PlatformJwtAuthGuard } from '@/domains/platform-auth/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '@/domains/platform-auth/guards/platform-permissions.guard';
import { PlatformJwtStrategy } from '@/domains/platform-auth/strategies/platform-jwt.strategy';
import { PlatformLogsController } from './platform-logs.controller';

const ROUTES = [
  ['findOperationLogs', 'operations', 'platform:log:audit:view'],
  ['findLoginLogs', 'logins', 'platform:log:login:view'],
  ['findErrors', 'errors', 'platform:log:error:view'],
  ['findAlerts', 'alerts', 'platform:log:alert:view'],
] as const;

const DETAIL_ROUTES = [
  ['findOperationLog', 'operations/:id', 'platform:log:audit:view'],
  ['findLoginLog', 'logins/:id', 'platform:log:login:view'],
  ['findError', 'errors/:source/:id', 'platform:log:error:view'],
  ['findAlert', 'alerts/:id', 'platform:log:alert:view'],
  ['findArchives', 'archives', 'platform:log:archive:view'],
  ['findArchive', 'archives/:id', 'platform:log:archive:view'],
  ['archiveDownload', 'archives/:archiveId/download', 'platform:log:archive:view'],
  ['exportStatus', 'exports/:jobId', 'platform:log:export'],
  ['exportDownload', 'exports/:jobId/download', 'platform:log:export'],
] as const;

const MUTATION_ROUTES = [
  ['stageArchiveRestore', 'archives/:archiveId/restore/stage', 'platform:log:archive:manage'],
  ['mergeArchiveRestore', 'archives/:archiveId/restore/merge', 'platform:log:archive:manage'],
  ['requestExport', 'exports', 'platform:log:export'],
] as const;

describe('PlatformLogsController', () => {
  it('protects every endpoint with only platform guards and permissions', () => {
    expect(Reflect.getMetadata(PATH_METADATA, PlatformLogsController)).toBe('platform/logs');
    expect(Reflect.getMetadata(GUARDS_METADATA, PlatformLogsController)).toEqual([
      PlatformJwtAuthGuard,
      PlatformPermissionsGuard,
    ]);
    for (const [name, path, permission] of ROUTES) {
      const handler = PlatformLogsController.prototype[name];
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.GET);
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
      expect(Reflect.getMetadata(PLATFORM_PERMISSIONS_KEY, handler)).toEqual([permission]);
    }
    for (const [name, path, permission] of DETAIL_ROUTES) {
      const handler = PlatformLogsController.prototype[name];
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.GET);
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
      expect(Reflect.getMetadata(PLATFORM_PERMISSIONS_KEY, handler)).toEqual([permission]);
    }
    for (const [name, path, permission] of MUTATION_ROUTES) {
      const handler = PlatformLogsController.prototype[name];
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.POST);
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
      expect(Reflect.getMetadata(PLATFORM_PERMISSIONS_KEY, handler)).toEqual([permission]);
    }
  });

  it('rejects a tenant JWT payload before Redis or a platform delegate is reached', async () => {
    const prisma = { platformUser: { findFirst: jest.fn() } };
    const redis = { validatePlatformToken: jest.fn() };
    const auth = { toSafeUser: jest.fn() };
    const strategy = new PlatformJwtStrategy(prisma as any, redis as any, auth as any);

    await expect(strategy.validate(
      { headers: { authorization: 'Bearer tenant-token-value' } },
      { sub: 1, platform: false },
    )).rejects.toBeInstanceOf(UnauthorizedException);
    expect(redis.validatePlatformToken).not.toHaveBeenCalled();
    expect(prisma.platformUser.findFirst).not.toHaveBeenCalled();
  });
});
