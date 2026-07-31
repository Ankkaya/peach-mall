import { Controller, Get, Param, Query, Res, StreamableFile } from '@nestjs/common';
import { LogExportService } from './log-export.service';

interface HeaderResponse {
  setHeader(name: string, value: string): unknown;
}

@Controller(['log-exports', 'api/log-exports'])
export class LogExportDownloadController {
  constructor(private readonly exports: LogExportService) {}

  @Get('download/:jobId')
  async download(
    @Param('jobId') jobId: string,
    @Query('token') token: string,
    @Res({ passthrough: true }) response: HeaderResponse,
  ): Promise<StreamableFile> {
    const result = await this.exports.openDownload(jobId, token);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Content-Type', 'application/gzip');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    return new StreamableFile(result.stream);
  }
}
