import { UnauthorizedException } from '@nestjs/common';
import {
  GUARDS_METADATA,
  MODULE_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { PlatformJwtAuthGuard } from '@/domains/platform-auth/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '@/domains/platform-auth/guards/platform-permissions.guard';
import { PlatformJwtStrategy } from '@/domains/platform-auth/strategies/platform-jwt.strategy';
import { PlatformAuditLogsController } from './platform-audit-logs.controller';
import { FullPlatformLogsController } from './full-platform-logs.controller';
import { PlatformLogsCoreModule } from './platform-logs-core.module';
import { PlatformLogsFullModule } from './platform-logs-full.module';
import { platformLogsImports } from './platform-logs.module';

function routes(controller: object): string[] {
  return Object.getOwnPropertyNames((controller as any).prototype)
    .filter((name) => name !== 'constructor')
    .map((name) => Reflect.getMetadata(PATH_METADATA, (controller as any).prototype[name]))
    .filter((path): path is string => typeof path === 'string');
}

describe('platform log controller boundaries', () => {
  it('keeps only operation and login routes in the basic controller', () => {
    expect(routes(PlatformAuditLogsController)).toEqual([
      'operations',
      'operations/:id',
      'logins',
      'logins/:id',
    ]);
    expect(routes(FullPlatformLogsController)).toContain('archives/:archiveId/restore/stage');
    expect(routes(FullPlatformLogsController)).not.toContain('operations');
  });

  it('protects both controller groups with only platform guards', () => {
    for (const controller of [PlatformAuditLogsController, FullPlatformLogsController]) {
      expect(Reflect.getMetadata(PATH_METADATA, controller)).toBe('platform/logs');
      expect(Reflect.getMetadata(GUARDS_METADATA, controller)).toEqual([
        PlatformJwtAuthGuard,
        PlatformPermissionsGuard,
      ]);
    }
  });

  it('selects a core-only module graph in basic mode', () => {
    expect(platformLogsImports('basic')).toEqual([PlatformLogsCoreModule]);
    expect(platformLogsImports('full')).toEqual([PlatformLogsFullModule]);
    expect(Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, PlatformLogsCoreModule))
      .toEqual([PlatformAuditLogsController]);
    expect(Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, PlatformLogsCoreModule))
      .not.toContain(FullPlatformLogsController);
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
