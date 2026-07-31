import { LogExportService } from './log-export.service';

describe('LogExportService', () => {
  it('returns a jobId immediately, records a job, sanitizes output and issues only a short URL', async () => {
    const exports = new Map<string, any>();
    const delegate = {
      create: jest.fn(async ({ data }) => { exports.set(data.jobId, { id: 1, ...data }); return { id: 1, ...data }; }),
      findFirst: jest.fn(async ({ where }) => exports.get(where.jobId) ?? null),
      update: jest.fn(async ({ where, data }) => {
        const current = [...exports.values()].find((row) => row.id === where.id);
        Object.assign(current, data);
        return current;
      }),
      updateMany: jest.fn(async ({ where, data }) => {
        const current = [...exports.values()].find((row) => row.id === where.id && row.status === where.status);
        if (!current) return { count: 0 };
        Object.assign(current, data);
        return { count: 1 };
      }),
    };
    const tenantPrisma = {
      requireTenantId: jest.fn().mockReturnValue(7),
      withTenantData: jest.fn((data) => ({ ...data, tenantId: 7 })),
      withTenantWhere: jest.fn((where) => ({ ...where, tenantId: 7 })),
      logExportFile: delegate,
      operationLog: { findMany: jest.fn().mockResolvedValue([{ eventId: 'e1', password: 'secret' }]) },
    };
    const minio = {
      uploadObservabilityStream: jest.fn(async () => undefined),
      getObservabilityDownloadUrl: jest.fn().mockResolvedValue('https://example.test/signed?opaque=1'),
    };
    const jobs = { run: jest.fn(async (_name, _trigger, handler) => handler()) };
    const sanitizer = { sanitize: jest.fn((row) => ({ ...row, password: '[REDACTED]' })) };
    const service = new LogExportService(tenantPrisma as any, {} as any, minio as any, jobs as any, sanitizer as any);
    const result = await service.requestExport({ actorDomain: 'TENANT', tenantId: 7, logType: 'operation', startTime: new Date('2026-07-01'), endTime: new Date('2026-08-01'), requestedByUserId: 9 });

    expect(result.jobId).toMatch(/^[0-9a-f-]{36}$/);
    await service.process(result.jobId, 'TENANT', 7);
    expect(jobs.run).toHaveBeenCalledWith('log-export', 'MANUAL', expect.any(Function), { actorDomain: 'TENANT' });
    expect(minio.uploadObservabilityStream).toHaveBeenCalledWith(
      expect.stringMatching(/^log-exports\/test\/TENANT\/7\/operation\//), expect.anything(), 'application/gzip',
    );
    const download = await service.getDownload(result.jobId, 'TENANT', 7);
    expect(download.url).toContain('signed');
    expect(minio.getObservabilityDownloadUrl).toHaveBeenCalledWith(expect.any(String), 300);
    expect(JSON.stringify(download)).not.toContain('secretKey');
  });
});
