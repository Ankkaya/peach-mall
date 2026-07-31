import { Readable } from 'node:stream';
import { LogArchiveDownloadService } from './log-archive-download.service';
import { LogDownloadTokenService } from './log-download-token.service';

const ARCHIVE_ID = '123e4567-e89b-42d3-a456-426614174000';
const TENANT_KEY = `log-archives/test/TENANT/7/operation/2026/07/${ARCHIVE_ID}.ndjson.gz`;
const PLATFORM_KEY = `log-archives/test/PLATFORM/platform/operation/2026/07/${ARCHIVE_ID}.ndjson.gz`;

describe('LogArchiveDownloadService', () => {
  beforeEach(() => {
    process.env.LOG_EXPORT_DOWNLOAD_SECRET = 'test-log-download-secret-with-at-least-32-characters';
  });

  function setup(row: any) {
    const tenantPrisma = {
      requireTenantId: jest.fn().mockReturnValue(7),
      withTenantWhere: jest.fn((where) => ({ ...where, tenantId: 7 })),
      logArchiveManifest: { findFirst: jest.fn().mockResolvedValue(row) },
    };
    const platformPrisma = {
      logArchiveManifest: { findFirst: jest.fn().mockResolvedValue(row) },
    };
    const minio = {
      statObservabilityObject: jest.fn().mockResolvedValue({ size: 42 }),
      downloadObservabilityStream: jest.fn().mockResolvedValue(Readable.from(Buffer.from('gzip'))),
    };
    const tenantContext = { run: jest.fn((_context, callback) => callback()) };
    const service = new LogArchiveDownloadService(
      tenantPrisma as any,
      platformPrisma as any,
      minio as any,
      new LogDownloadTokenService(),
      tenantContext as any,
    );
    return { service, tenantPrisma, platformPrisma, minio, tenantContext };
  }

  it.each([
    ['TENANT', 7, TENANT_KEY],
    ['PLATFORM', undefined, PLATFORM_KEY],
  ] as const)('issues a same-origin URL and rechecks a VERIFIED %s archive before streaming', async (actorDomain, tenantId, objectKey) => {
    const row = { archiveId: ARCHIVE_ID, actorDomain, tenantId: tenantId ?? null, status: 'VERIFIED', objectKey };
    const { service, minio, tenantContext } = setup(row);

    const download = await service.getDownload(ARCHIVE_ID, actorDomain, tenantId);
    expect(download).toEqual({
      url: expect.stringMatching(new RegExp(`^/api/log-archives/download/${ARCHIVE_ID}\\?token=`)),
      expiresIn: 300,
    });
    expect(download.url).not.toContain(process.env.MINIO_ENDPOINT || 'localhost:9000');
    const token = new URL(download.url, 'https://public.example').searchParams.get('token')!;
    await expect(service.openDownload(ARCHIVE_ID, token)).resolves.toEqual({
      stream: expect.any(Readable), filename: `archive-${ARCHIVE_ID}.ndjson.gz`,
    });
    expect(minio.statObservabilityObject).toHaveBeenCalledTimes(2);
    expect(minio.downloadObservabilityStream).toHaveBeenCalledWith(objectKey);
    if (actorDomain === 'TENANT') {
      expect(tenantContext.run).toHaveBeenCalledWith({ tenantId: 7 }, expect.any(Function));
    }
  });

  it('does not authorize a tenant archive from another current tenant', async () => {
    const row = { archiveId: ARCHIVE_ID, actorDomain: 'TENANT', tenantId: 8, status: 'VERIFIED', objectKey: TENANT_KEY };
    const { service, tenantPrisma } = setup(row);
    tenantPrisma.requireTenantId.mockReturnValue(8);

    await expect(service.getDownload(ARCHIVE_ID, 'TENANT', 7)).rejects.toThrow('租户边界');
    expect(tenantPrisma.logArchiveManifest.findFirst).not.toHaveBeenCalled();
  });

  it('keeps platform authorization strictly tenant-null and PLATFORM-only', async () => {
    const row = { archiveId: ARCHIVE_ID, actorDomain: 'PLATFORM', tenantId: null, status: 'VERIFIED', objectKey: PLATFORM_KEY };
    const { service, platformPrisma } = setup(row);
    await service.getDownload(ARCHIVE_ID, 'PLATFORM');
    expect(platformPrisma.logArchiveManifest.findFirst).toHaveBeenCalledWith({
      where: { archiveId: ARCHIVE_ID, actorDomain: 'PLATFORM', tenantId: null },
    });
    await expect(service.getDownload(ARCHIVE_ID, 'SYSTEM')).rejects.toThrow('actor domain');
  });

  it.each(['RUNNING', 'FAILED', 'EXPIRED'])('rejects a %s manifest', async (status) => {
    const { service, minio } = setup({
      archiveId: ARCHIVE_ID, actorDomain: 'PLATFORM', tenantId: null, status, objectKey: PLATFORM_KEY,
    });
    await expect(service.getDownload(ARCHIVE_ID, 'PLATFORM')).rejects.toThrow('尚未通过验证');
    expect(minio.statObservabilityObject).not.toHaveBeenCalled();
  });

  it('rejects a deleted object and an object key outside the observability allowlist', async () => {
    const missing = setup({
      archiveId: ARCHIVE_ID, actorDomain: 'PLATFORM', tenantId: null, status: 'VERIFIED', objectKey: PLATFORM_KEY,
    });
    missing.minio.statObservabilityObject.mockRejectedValue(new Error('not found'));
    await expect(missing.service.getDownload(ARCHIVE_ID, 'PLATFORM')).rejects.toThrow('not found');

    const invalid = setup({
      archiveId: ARCHIVE_ID, actorDomain: 'PLATFORM', tenantId: null, status: 'VERIFIED', objectKey: '../secret',
    });
    invalid.minio.statObservabilityObject.mockRejectedValue(new Error('可观测性对象 key 无效'));
    await expect(invalid.service.getDownload(ARCHIVE_ID, 'PLATFORM')).rejects.toThrow('key 无效');
    expect(invalid.minio.downloadObservabilityStream).not.toHaveBeenCalled();
  });

  it('rejects a manifest object key belonging to another tenant or actor domain', async () => {
    const tenant = setup({
      archiveId: ARCHIVE_ID, actorDomain: 'TENANT', tenantId: 7, status: 'VERIFIED',
      objectKey: TENANT_KEY.replace('/TENANT/7/', '/TENANT/8/'),
    });
    await expect(tenant.service.getDownload(ARCHIVE_ID, 'TENANT', 7)).rejects.toThrow('授权边界');
    expect(tenant.minio.statObservabilityObject).not.toHaveBeenCalled();

    const platform = setup({
      archiveId: ARCHIVE_ID, actorDomain: 'PLATFORM', tenantId: null, status: 'VERIFIED',
      objectKey: PLATFORM_KEY.replace('/PLATFORM/platform/', '/SYSTEM/system/'),
    });
    await expect(platform.service.getDownload(ARCHIVE_ID, 'PLATFORM')).rejects.toThrow('授权边界');
    expect(platform.minio.statObservabilityObject).not.toHaveBeenCalled();
  });
});
