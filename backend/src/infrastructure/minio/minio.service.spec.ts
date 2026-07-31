import { Readable } from 'node:stream';
import { MinioService } from './minio.service';

describe('MinioService observability objects', () => {
  let service: MinioService;
  let client: { putObject: jest.Mock; getObject: jest.Mock; statObject: jest.Mock; removeObject: jest.Mock };

  beforeEach(() => {
    service = new MinioService();
    client = {
      putObject: jest.fn().mockResolvedValue({ etag: 'etag' }),
      getObject: jest.fn().mockResolvedValue(Readable.from(Buffer.from('stored'))),
      statObject: jest.fn().mockResolvedValue({ size: 6, metaData: {} }),
      removeObject: jest.fn().mockResolvedValue(undefined),
    };
    (service as any).minioClient = client;
  });

  it('deletes archive expiry objects only through the same allowlisted key boundary', async () => {
    const key = 'log-archives/test/SYSTEM/system/operation/2025/01/archive.ndjson.gz';
    await service.deleteObservabilityObject(key);
    expect(client.removeObject).toHaveBeenCalledWith(expect.any(String), key);
    await expect(service.deleteObservabilityObject('uploads/tenant-file')).rejects.toThrow(
      '可观测性对象 key 无效',
    );
  });

  it('uploads, reads and stats only fixed observability prefixes in the configured bucket', async () => {
    const key = 'log-archives/test/TENANT/12/operation/2026/07/archive.ndjson.gz';
    await service.uploadObservabilityStream(key, Readable.from(Buffer.from('stored')), 'application/gzip');
    await service.downloadObservabilityStream(key);
    await service.statObservabilityObject(key);

    expect(client.putObject).toHaveBeenCalledWith(
      expect.any(String), key, expect.any(Readable), undefined,
      { 'Content-Type': 'application/gzip' },
    );
    expect(client.getObject).toHaveBeenCalledWith(expect.any(String), key);
    expect(client.statObject).toHaveBeenCalledWith(expect.any(String), key);
  });

  it.each([
    '../log-archives/a',
    'log-archives/../../secret',
    'uploads/tenant-file',
    '/log-exports/file',
    'log-exports\\file',
  ])('rejects traversal or non-allowlisted object key %s', async (key) => {
    await expect(service.downloadObservabilityStream(key)).rejects.toThrow('可观测性对象 key 无效');
    expect(client.getObject).not.toHaveBeenCalled();
  });

  it('bounds signed download URLs to a short lifetime', async () => {
    (client as any).presignedGetObject = jest.fn().mockResolvedValue('https://example.test/signed');
    const key = 'log-exports/test/TENANT/7/operation/2026-07-31/file.ndjson.gz';
    await expect(service.getObservabilityDownloadUrl(key, 301))
      .rejects.toThrow('下载链接有效期');
    await service.getObservabilityDownloadUrl(key, 300);
    expect((client as any).presignedGetObject).toHaveBeenCalledWith(
      expect.any(String), key, 300,
    );
  });
});
