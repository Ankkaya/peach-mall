import { Controller, Get, Param, Query, Res, StreamableFile } from '@nestjs/common';
import { LogArchiveDownloadService } from './log-archive-download.service';

interface HeaderResponse {
  setHeader(name: string, value: string): unknown;
}

@Controller(['log-archives', 'api/log-archives'])
export class LogArchiveDownloadController {
  constructor(private readonly archives: LogArchiveDownloadService) {}

  @Get('download/:archiveId')
  async download(
    @Param('archiveId') archiveId: string,
    @Query('token') token: string,
    @Res({ passthrough: true }) response: HeaderResponse,
  ): Promise<StreamableFile> {
    const result = await this.archives.openDownload(archiveId, token);
    response.setHeader('Content-Type', 'application/gzip');
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    return new StreamableFile(result.stream);
  }
}
