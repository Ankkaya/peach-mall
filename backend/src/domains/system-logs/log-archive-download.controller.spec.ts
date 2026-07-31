import { StreamableFile } from '@nestjs/common';
import { Readable } from 'node:stream';
import { LogArchiveDownloadController } from './log-archive-download.controller';

describe('LogArchiveDownloadController', () => {
  it('streams a fixed safe filename with private no-store and anti-sniffing headers', async () => {
    const archiveId = '123e4567-e89b-42d3-a456-426614174000';
    const service = { openDownload: jest.fn().mockResolvedValue({
      stream: Readable.from(Buffer.from('gzip')),
      filename: `archive-${archiveId}.ndjson.gz`,
    }) };
    const response = { setHeader: jest.fn() };
    const controller = new LogArchiveDownloadController(service as any);

    const result = await controller.download(archiveId, 'v1.payload.signature', response as any);

    expect(result).toBeInstanceOf(StreamableFile);
    expect(response.setHeader.mock.calls).toEqual(expect.arrayContaining([
      ['Content-Type', 'application/gzip'],
      ['Cache-Control', 'private, no-store'],
      ['X-Content-Type-Options', 'nosniff'],
      ['Referrer-Policy', 'no-referrer'],
      ['Content-Disposition', `attachment; filename="archive-${archiveId}.ndjson.gz"`],
    ]));
  });
});
