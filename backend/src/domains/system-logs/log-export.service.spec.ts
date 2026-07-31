import { LogExportService } from './log-export.service';
import { Readable } from 'node:stream';
import { LogDownloadTokenService } from './log-download-token.service';

describe('LogExportService', () => {
  beforeEach(() => {
    process.env.LOG_EXPORT_DOWNLOAD_SECRET = 'test-log-export-download-secret-at-least-32-characters';
  });

  it('returns a jobId immediately, sanitizes output and issues only a same-origin proxy URL', async () => {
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
      downloadObservabilityStream: jest.fn().mockResolvedValue(Readable.from(Buffer.from('gzip'))),
    };
    const jobs = { run: jest.fn(async (_name, _trigger, handler) => handler()) };
    const sanitizer = { sanitize: jest.fn((row) => ({ ...row, password: '[REDACTED]' })) };
    const tenantContext = { run: jest.fn((_context, callback) => callback()) };
    const service = new LogExportService(
      tenantPrisma as any, {} as any, minio as any, jobs as any, sanitizer as any,
      new LogDownloadTokenService(), tenantContext as any,
    );
    const result = await service.requestExport({ actorDomain: 'TENANT', tenantId: 7, logType: 'operation', startTime: new Date('2026-07-01'), endTime: new Date('2026-08-01'), requestedByUserId: 9 });

    expect(result.jobId).toMatch(/^[0-9a-f-]{36}$/);
    await service.process(result.jobId, 'TENANT', 7);
    expect(jobs.run).toHaveBeenCalledWith('log-export', 'MANUAL', expect.any(Function), { actorDomain: 'TENANT' });
    expect(minio.uploadObservabilityStream).toHaveBeenCalledWith(
      expect.stringMatching(/^log-exports\/test\/TENANT\/7\/operation\//), expect.anything(), 'application/gzip',
    );
    const download = await service.getDownload(result.jobId, 'TENANT', 7);
    expect(download.expiresIn).toBe(300);
    expect(download.url).toMatch(new RegExp(`^/api/log-exports/download/${result.jobId}\\?token=`));
    expect(download.url).not.toContain(process.env.MINIO_ENDPOINT || 'localhost:9000');
    const token = new URL(download.url, 'https://public.example').searchParams.get('token')!;
    const opened = await service.openDownload(result.jobId, token);
    expect(opened.filename).toBe(`logs-${result.jobId}.ndjson.gz`);
    expect(minio.downloadObservabilityStream).toHaveBeenCalledWith(expect.stringMatching(/^log-exports\//));
    expect(tenantContext.run).toHaveBeenCalledWith({ tenantId: 7 }, expect.any(Function));
    expect(JSON.stringify(download)).not.toContain('secretKey');

    const stored = exports.get(result.jobId);
    stored.status = 'PENDING';
    await expect(service.openDownload(result.jobId, token)).rejects.toThrow('下载授权无效');
    stored.status = 'COMPLETED';
    stored.expiresAt = new Date(Date.now() - 1);
    await expect(service.openDownload(result.jobId, token)).rejects.toThrow('导出文件已过期');

    await expect(service.openDownload(result.jobId, `${token}tampered`)).rejects.toThrow(
      '下载授权无效',
    );
  });

  it('fails closed in production when the independent download secret is absent', async () => {
    const previousEnv = process.env.NODE_ENV;
    const previousSecret = process.env.LOG_EXPORT_DOWNLOAD_SECRET;
    process.env.NODE_ENV = 'production';
    delete process.env.LOG_EXPORT_DOWNLOAD_SECRET;
    const jobId = '123e4567-e89b-42d3-a456-426614174000';
    const row = {
      jobId, actorDomain: 'TENANT', tenantId: 7, status: 'COMPLETED',
      expiresAt: new Date(Date.now() + 60_000), objectKey: 'log-exports/test/TENANT/7/operation/x/file.gz',
    };
    const tenantPrisma = {
      requireTenantId: jest.fn().mockReturnValue(7),
      withTenantWhere: jest.fn((where) => ({ ...where, tenantId: 7 })),
      logExportFile: { findFirst: jest.fn().mockResolvedValue(row) },
    };
    const service = new LogExportService(
      tenantPrisma as any, {} as any, {} as any, {} as any, {} as any,
      new LogDownloadTokenService(),
    );
    try {
      await expect(service.getDownload(jobId, 'TENANT', 7)).rejects.toThrow(
        'LOG_EXPORT_DOWNLOAD_SECRET',
      );
    } finally {
      process.env.NODE_ENV = previousEnv;
      if (previousSecret === undefined) delete process.env.LOG_EXPORT_DOWNLOAD_SECRET;
      else process.env.LOG_EXPORT_DOWNLOAD_SECRET = previousSecret;
    }
  });
});
