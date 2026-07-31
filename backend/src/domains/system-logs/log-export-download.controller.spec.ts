import { StreamableFile } from '@nestjs/common';
import { Readable } from 'node:stream';
import { LogExportDownloadController } from './log-export-download.controller';

describe('LogExportDownloadController', () => {
  it('streams a safe attachment through a private no-store same-origin response', async () => {
    const stream = Readable.from(Buffer.from('gzip'));
    const service = {
      openDownload: jest.fn().mockResolvedValue({
        stream,
        filename: 'logs-123e4567-e89b-42d3-a456-426614174000.ndjson.gz',
      }),
    };
    const response = { setHeader: jest.fn() };
    const controller = new LogExportDownloadController(service as any);

    const result = await controller.download(
      '123e4567-e89b-42d3-a456-426614174000', 'v1.payload.signature', response as any,
    );

    expect(result).toBeInstanceOf(StreamableFile);
    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
    expect(response.setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      'attachment; filename="logs-123e4567-e89b-42d3-a456-426614174000.ndjson.gz"',
    );
  });
});
