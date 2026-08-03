import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { LogAction } from '@prisma/client';
import { Audit } from '@/common/observability/audit/audit.decorator';
import { PagedTimeRangeDto } from '@/common/dto/paged-time-range.dto';
import { RequirePlatformPermissions } from '@/domains/platform-auth/decorators/platform-permissions.decorator';
import { PlatformJwtAuthGuard } from '@/domains/platform-auth/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '@/domains/platform-auth/guards/platform-permissions.guard';
import { QueryAlertDto } from '@/domains/system-logs/dto/query-alert.dto';
import { QueryErrorLogDto } from '@/domains/system-logs/dto/query-error-log.dto';
import { RequestLogExportDto } from '@/domains/system-logs/dto/request-log-export.dto';
import { RequestLogRestoreDto } from '@/domains/system-logs/dto/request-log-restore.dto';
import { LogArchiveDownloadService } from '@/domains/system-logs/log-archive-download.service';
import { LogArchiveService } from '@/domains/system-logs/log-archive.service';
import { LogExportService } from '@/domains/system-logs/log-export.service';
import { PlatformLogsService } from './platform-logs.service';

@ApiTags('平台接口/日志管理')
@Controller('platform/logs')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
@ApiBearerAuth()
export class FullPlatformLogsController {
  constructor(
    private readonly service: PlatformLogsService,
    private readonly archiveService: LogArchiveService,
    private readonly exportService: LogExportService,
    private readonly archiveDownloads: LogArchiveDownloadService,
  ) {}

  @Get('errors')
  @RequirePlatformPermissions('platform:log:error:view')
  @ApiOperation({ summary: '平台前后端异常日志列表' })
  findErrors(@Query() query: QueryErrorLogDto) {
    return this.service.findErrors(query);
  }

  @Get('errors/:source/:id')
  @RequirePlatformPermissions('platform:log:error:view')
  @ApiOperation({ summary: '平台异常日志详情' })
  findError(@Param('source') source: string, @Param('id') id: string) {
    return this.service.findError(source, Number(id));
  }

  @Get('alerts')
  @RequirePlatformPermissions('platform:log:alert:view')
  @ApiOperation({ summary: '平台告警事件列表' })
  findAlerts(@Query() query: QueryAlertDto) {
    return this.service.findAlerts(query);
  }

  @Get('alerts/:id')
  @RequirePlatformPermissions('platform:log:alert:view')
  @ApiOperation({ summary: '平台告警事件详情' })
  findAlert(@Param('id') id: string) {
    return this.service.findAlert(Number(id));
  }

  @Get('archives')
  @RequirePlatformPermissions('platform:log:archive:view')
  findArchives(@Query() query: PagedTimeRangeDto) {
    return this.service.findArchives(query);
  }

  @Get('archives/:id')
  @RequirePlatformPermissions('platform:log:archive:view')
  findArchive(@Param('id') id: string) {
    return this.service.findArchive(Number(id));
  }

  @Get('archives/:archiveId/download')
  @RequirePlatformPermissions('platform:log:archive:view')
  archiveDownload(@Param('archiveId') archiveId: string) {
    return this.archiveDownloads.getDownload(archiveId, 'PLATFORM');
  }

  @Post('archives/:archiveId/restore/stage')
  @Audit({
    module: 'platform-logs', action: LogAction.CREATE, semanticAction: 'STAGE_LOG_RESTORE',
    targetType: 'LogArchiveManifest', targetId: 'params.archiveId', captureDiff: false, critical: true,
  })
  @RequirePlatformPermissions('platform:log:archive:manage')
  stageArchiveRestore(@Param('archiveId') archiveId: string, @Request() request: any) {
    return this.archiveService.stageRestore({
      archiveId,
      actorDomain: 'PLATFORM',
      adminUserId: platformUserId(request),
    });
  }

  @Post('archives/:archiveId/restore/merge')
  @Audit({
    module: 'platform-logs', action: LogAction.CREATE, semanticAction: 'MERGE_LOG_RESTORE',
    targetType: 'LogArchiveManifest', targetId: 'params.archiveId', captureDiff: false, critical: true,
  })
  @RequirePlatformPermissions('platform:log:archive:manage')
  mergeArchiveRestore(
    @Param('archiveId') archiveId: string,
    @Request() request: any,
    @Body() dto: RequestLogRestoreDto,
  ) {
    return this.archiveService.mergeRestore({
      archiveId,
      actorDomain: 'PLATFORM',
      adminUserId: platformUserId(request),
      reason: dto.reason,
    });
  }

  @Post('exports')
  @Audit({
    module: 'platform-logs', action: LogAction.CREATE, semanticAction: 'REQUEST_LOG_EXPORT',
    targetType: 'LogExportFile', targetId: 'result.jobId', captureDiff: false, critical: false,
  })
  @RequirePlatformPermissions('platform:log:export')
  requestExport(@Request() request: any, @Body() dto: RequestLogExportDto) {
    return this.exportService.requestExport({
      actorDomain: 'PLATFORM',
      logType: dto.logType,
      startTime: new Date(dto.startTime),
      endTime: new Date(dto.endTime),
      requestedByUserId: platformUserId(request),
    });
  }

  @Get('exports/:jobId')
  @RequirePlatformPermissions('platform:log:export')
  exportStatus(@Param('jobId') jobId: string) {
    return this.exportService.getStatus(jobId, 'PLATFORM');
  }

  @Get('exports/:jobId/download')
  @RequirePlatformPermissions('platform:log:export')
  exportDownload(@Param('jobId') jobId: string) {
    return this.exportService.getDownload(jobId, 'PLATFORM');
  }
}

export function platformUserId(request: any): number {
  const value = Number(request.user?.userId ?? request.user?.sub);
  if (!Number.isInteger(value) || value <= 0) throw new Error('平台管理员标识无效');
  return value;
}
