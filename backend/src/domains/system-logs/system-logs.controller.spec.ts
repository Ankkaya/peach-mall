import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { PERMISSIONS_KEY } from '@/auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '@/auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '@/auth/guards/permissions.guard';
import { AUDIT_METADATA_KEY } from '@/common/observability/audit/audit.types';
import { SystemLogsController } from './system-logs.controller';

const ROUTES = [
  ['findOperationLogs', RequestMethod.GET, 'operations', 'system:audit:view'],
  ['findLoginLogs', RequestMethod.GET, 'logins', 'system:login-log:view'],
  ['findAccessLogs', RequestMethod.GET, 'access', 'system:access-log:view'],
  ['findBackendErrorLogs', RequestMethod.GET, 'errors/backend', 'system:error-log:view'],
  ['findFrontendErrorLogs', RequestMethod.GET, 'errors/frontend', 'system:error-log:view'],
  ['updateErrorStatus', RequestMethod.PATCH, 'errors/:source/:id/status', 'system:error-log:process'],
  ['findJobLogs', RequestMethod.GET, 'jobs', 'system:job-log:view'],
  ['findAlerts', RequestMethod.GET, 'alerts', 'system:alert:view'],
  ['acknowledgeAlert', RequestMethod.PATCH, 'alerts/:id/acknowledge', 'system:alert:ack'],
  ['findArchives', RequestMethod.GET, 'archives', 'system:log-archive:view'],
  ['findOperationLog', RequestMethod.GET, 'operations/:id', 'system:audit:view'],
  ['findLoginLog', RequestMethod.GET, 'logins/:id', 'system:login-log:view'],
  ['findAccessLog', RequestMethod.GET, 'access/:id', 'system:access-log:view'],
  ['findErrorLog', RequestMethod.GET, 'errors/:source/:id', 'system:error-log:view'],
  ['findJobLog', RequestMethod.GET, 'jobs/:id', 'system:job-log:view'],
  ['findAlert', RequestMethod.GET, 'alerts/:id', 'system:alert:view'],
  ['findArchive', RequestMethod.GET, 'archives/:id', 'system:log-archive:view'],
  ['archiveDownload', RequestMethod.GET, 'archives/:archiveId/download', 'system:log-archive:view'],
  ['stageArchiveRestore', RequestMethod.POST, 'archives/:archiveId/restore/stage', 'system:log-archive:manage'],
  ['mergeArchiveRestore', RequestMethod.POST, 'archives/:archiveId/restore/merge', 'system:log-archive:manage'],
  ['requestExport', RequestMethod.POST, 'exports', 'system:log-export'],
  ['exportStatus', RequestMethod.GET, 'exports/:jobId', 'system:log-export'],
  ['exportDownload', RequestMethod.GET, 'exports/:jobId/download', 'system:log-export'],
] as const;

describe('SystemLogsController', () => {
  it('uses tenant authentication and tenant permissions for every route', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, SystemLogsController);
    expect(guards).toEqual([JwtAuthGuard, PermissionsGuard]);

    for (const [name, requestMethod, path, permission] of ROUTES) {
      const handler = SystemLogsController.prototype[name];
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(requestMethod);
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
      expect(Reflect.getMetadata(PERMISSIONS_KEY, handler)).toEqual([permission]);
    }
  });

  it('passes the authenticated tenant user to process and acknowledgement operations', async () => {
    const service = {
      updateErrorStatus: jest.fn().mockResolvedValue({ id: 1 }),
      acknowledgeAlert: jest.fn().mockResolvedValue({ id: 2 }),
    };
    const controller = new SystemLogsController(service as any);
    const request = { user: { userId: 77 } };

    await controller.updateErrorStatus('backend', '1', request, { processStatus: 'RESOLVED' });
    await controller.acknowledgeAlert('2', request, { note: 'done' });

    expect(service.updateErrorStatus).toHaveBeenCalledWith(
      'backend', 1, { processStatus: 'RESOLVED' }, 77,
    );
    expect(service.acknowledgeAlert).toHaveBeenCalledWith(2, { note: 'done' }, 77);
  });

  it('marks processing mutations for stable non-critical audit delivery', () => {
    expect(Reflect.getMetadata(
      AUDIT_METADATA_KEY,
      SystemLogsController.prototype.updateErrorStatus,
    )).toEqual(expect.objectContaining({
      module: 'system-logs',
      semanticAction: 'PROCESS_ERROR',
      targetType: 'ErrorLog',
      targetId: 'params.id',
      critical: false,
    }));
    expect(Reflect.getMetadata(
      AUDIT_METADATA_KEY,
      SystemLogsController.prototype.acknowledgeAlert,
    )).toEqual(expect.objectContaining({
      module: 'system-logs',
      semanticAction: 'ACKNOWLEDGE_ALERT',
      targetType: 'AlertEvent',
      targetId: 'params.id',
      critical: false,
    }));
  });

  it('requires createdAt alongside the composite ApiAccessLog id', async () => {
    const service = { findAccessLog: jest.fn().mockResolvedValue({ id: 7 }) };
    const controller = new SystemLogsController(service as any);

    await controller.findAccessLog('7', '2026-07-15T12:00:00.000Z');

    expect(service.findAccessLog).toHaveBeenCalledWith(7, '2026-07-15T12:00:00.000Z');
  });

  it('audits export requests and makes both restore confirmations critical', () => {
    expect(Reflect.getMetadata(AUDIT_METADATA_KEY, SystemLogsController.prototype.requestExport))
      .toEqual(expect.objectContaining({ semanticAction: 'REQUEST_LOG_EXPORT', critical: false }));
    for (const handler of [
      SystemLogsController.prototype.stageArchiveRestore,
      SystemLogsController.prototype.mergeArchiveRestore,
    ]) {
      expect(Reflect.getMetadata(AUDIT_METADATA_KEY, handler))
        .toEqual(expect.objectContaining({ critical: true }));
    }
  });
});
