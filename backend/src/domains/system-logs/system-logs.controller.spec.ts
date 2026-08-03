import { RequestMethod } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  MODULE_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { PERMISSIONS_KEY } from '@/auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '@/auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '@/auth/guards/permissions.guard';
import { AUDIT_METADATA_KEY } from '@/common/observability/audit/audit.types';
import { SystemAuditLogsController } from './system-audit-logs.controller';
import { FullSystemLogsController } from './full-system-logs.controller';
import { SystemLogsCoreModule } from './system-logs-core.module';
import { SystemLogsFullModule } from './system-logs-full.module';
import { systemLogsImports } from './system-logs.module';

function routes(controller: object): string[] {
  return Object.getOwnPropertyNames((controller as any).prototype)
    .filter((name) => name !== 'constructor')
    .map((name) => Reflect.getMetadata(PATH_METADATA, (controller as any).prototype[name]))
    .filter((path): path is string => typeof path === 'string');
}

describe('system log controller boundaries', () => {
  it('keeps only operation and login routes in the basic controller', () => {
    expect(routes(SystemAuditLogsController)).toEqual([
      'operations',
      'operations/:id',
      'logins',
      'logins/:id',
    ]);
    expect(routes(FullSystemLogsController)).toContain('access');
    expect(routes(FullSystemLogsController)).not.toContain('operations');
  });

  it('protects both controller groups with tenant guards and permissions', () => {
    for (const controller of [SystemAuditLogsController, FullSystemLogsController]) {
      expect(Reflect.getMetadata(PATH_METADATA, controller)).toBe('system-logs');
      expect(Reflect.getMetadata(GUARDS_METADATA, controller)).toEqual([
        JwtAuthGuard,
        PermissionsGuard,
      ]);
    }
    expect(Reflect.getMetadata(
      PERMISSIONS_KEY,
      SystemAuditLogsController.prototype.findOperationLogs,
    )).toEqual(['system:audit:view']);
    expect(Reflect.getMetadata(
      METHOD_METADATA,
      FullSystemLogsController.prototype.updateErrorStatus,
    )).toBe(RequestMethod.PATCH);
  });

  it('selects a core-only module graph in basic mode', () => {
    expect(systemLogsImports('basic')).toEqual([SystemLogsCoreModule]);
    expect(systemLogsImports('full')).toEqual([SystemLogsFullModule]);
    expect(Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, SystemLogsCoreModule))
      .toEqual([SystemAuditLogsController]);
    expect(Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, SystemLogsCoreModule))
      .not.toContain(FullSystemLogsController);
  });

  it('preserves mutation audit metadata in the full controller', () => {
    expect(Reflect.getMetadata(
      AUDIT_METADATA_KEY,
      FullSystemLogsController.prototype.updateErrorStatus,
    )).toEqual(expect.objectContaining({
      semanticAction: 'PROCESS_ERROR',
      critical: false,
    }));
    expect(Reflect.getMetadata(
      AUDIT_METADATA_KEY,
      FullSystemLogsController.prototype.requestExport,
    )).toEqual(expect.objectContaining({
      semanticAction: 'REQUEST_LOG_EXPORT',
      critical: false,
    }));
  });

  it('requires createdAt alongside the composite ApiAccessLog id', async () => {
    const service = { findAccessLog: jest.fn().mockResolvedValue({ id: 7 }) };
    const controller = new FullSystemLogsController(
      service as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await controller.findAccessLog('7', '2026-07-15T12:00:00.000Z');

    expect(service.findAccessLog).toHaveBeenCalledWith(7, '2026-07-15T12:00:00.000Z');
  });
});
