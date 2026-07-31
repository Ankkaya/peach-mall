import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
  Optional,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '@/auth/guards/permissions.guard';
import { RequirePermissions } from '@/auth/decorators/permissions.decorator';
import { PagedTimeRangeDto } from '@/common/dto/paged-time-range.dto';
import { Audit } from '@/common/observability/audit/audit.decorator';
import { LogAction } from '@prisma/client';
import { AcknowledgeAlertDto } from './dto/acknowledge-alert.dto';
import { QueryAccessLogDto } from './dto/query-access-log.dto';
import { QueryAlertDto } from './dto/query-alert.dto';
import { QueryErrorLogDto } from './dto/query-error-log.dto';
import { QueryJobLogDto } from './dto/query-job-log.dto';
import { QueryLoginLogDto } from './dto/query-login-log.dto';
import { QueryOperationLogDto } from './dto/query-operation-log.dto';
import { UpdateErrorStatusDto } from './dto/update-error-status.dto';
import { RequestLogExportDto } from './dto/request-log-export.dto';
import { RequestLogRestoreDto } from './dto/request-log-restore.dto';
import { LogArchiveService } from './log-archive.service';
import { LogExportService } from './log-export.service';
import { LogArchiveDownloadService } from './log-archive-download.service';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { type ErrorSource, SystemLogsService } from './system-logs.service';

@ApiTags('后台接口/系统日志')
@Controller('system-logs')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@ApiBearerAuth()
export class SystemLogsController {
  constructor(
    private readonly systemLogsService: SystemLogsService,
    @Optional() private readonly archiveService?: LogArchiveService,
    @Optional() private readonly exportService?: LogExportService,
    @Optional() private readonly tenantContext?: TenantContextService,
    @Optional() private readonly archiveDownloads?: LogArchiveDownloadService,
  ) {}

  @Get('operations')
  @RequirePermissions('system:audit:view')
  @ApiOperation({ summary: '操作审计日志列表' })
  @ApiOkResponse()
  findOperationLogs(@Query() query: QueryOperationLogDto) {
    return this.systemLogsService.findOperationLogs(query);
  }

  @Get('operations/:id')
  @RequirePermissions('system:audit:view')
  @ApiOperation({ summary: '操作审计日志详情' })
  findOperationLog(@Param('id') id: string) {
    return this.systemLogsService.findOperationLog(Number(id));
  }

  @Get('logins')
  @RequirePermissions('system:login-log:view')
  @ApiOperation({ summary: '登录安全日志列表' })
  @ApiOkResponse()
  findLoginLogs(@Query() query: QueryLoginLogDto) {
    return this.systemLogsService.findLoginLogs(query);
  }

  @Get('logins/:id')
  @RequirePermissions('system:login-log:view')
  @ApiOperation({ summary: '登录安全日志详情' })
  findLoginLog(@Param('id') id: string) {
    return this.systemLogsService.findLoginLog(Number(id));
  }

  @Get('access')
  @RequirePermissions('system:access-log:view')
  @ApiOperation({ summary: 'API 访问日志列表' })
  findAccessLogs(@Query() query: QueryAccessLogDto) {
    return this.systemLogsService.findAccessLogs(query);
  }

  @Get('access/:id')
  @RequirePermissions('system:access-log:view')
  @ApiOperation({ summary: 'API 访问日志详情' })
  findAccessLog(@Param('id') id: string, @Query('createdAt') createdAt: string) {
    return this.systemLogsService.findAccessLog(Number(id), createdAt);
  }

  @Get('errors/backend')
  @RequirePermissions('system:error-log:view')
  @ApiOperation({ summary: '后端异常日志列表' })
  findBackendErrorLogs(@Query() query: QueryErrorLogDto) {
    return this.systemLogsService.findBackendErrorLogs(query);
  }

  @Get('errors/frontend')
  @RequirePermissions('system:error-log:view')
  @ApiOperation({ summary: '前端异常日志列表' })
  findFrontendErrorLogs(@Query() query: QueryErrorLogDto) {
    return this.systemLogsService.findFrontendErrorLogs(query);
  }

  @Get('errors/:source/:id')
  @RequirePermissions('system:error-log:view')
  @ApiOperation({ summary: '异常日志详情' })
  findErrorLog(@Param('source') source: string, @Param('id') id: string) {
    return this.systemLogsService.findErrorLog(parseErrorSource(source), Number(id));
  }

  @Patch('errors/:source/:id/status')
  @Audit({
    module: 'system-logs',
    action: LogAction.UPDATE,
    semanticAction: 'PROCESS_ERROR',
    targetType: 'ErrorLog',
    targetId: 'params.id',
    captureDiff: false,
    critical: false,
  })
  @RequirePermissions('system:error-log:process')
  @ApiOperation({ summary: '更新异常处理状态' })
  updateErrorStatus(
    @Param('source') source: string,
    @Param('id') id: string,
    @Request() request: any,
    @Body() dto: UpdateErrorStatusDto,
  ) {
    return this.systemLogsService.updateErrorStatus(
      parseErrorSource(source),
      Number(id),
      dto,
      Number(request.user?.userId ?? request.user?.sub),
    );
  }

  @Get('jobs')
  @RequirePermissions('system:job-log:view')
  @ApiOperation({ summary: '任务执行日志列表' })
  findJobLogs(@Query() query: QueryJobLogDto) {
    return this.systemLogsService.findJobLogs(query);
  }

  @Get('jobs/:id')
  @RequirePermissions('system:job-log:view')
  @ApiOperation({ summary: '任务执行日志详情' })
  findJobLog(@Param('id') id: string) {
    return this.systemLogsService.findJobLog(Number(id));
  }

  @Get('alerts')
  @RequirePermissions('system:alert:view')
  @ApiOperation({ summary: '告警事件列表' })
  findAlerts(@Query() query: QueryAlertDto) {
    return this.systemLogsService.findAlerts(query);
  }

  @Get('alerts/:id')
  @RequirePermissions('system:alert:view')
  @ApiOperation({ summary: '告警事件详情' })
  findAlert(@Param('id') id: string) {
    return this.systemLogsService.findAlert(Number(id));
  }

  @Patch('alerts/:id/acknowledge')
  @Audit({
    module: 'system-logs',
    action: LogAction.UPDATE,
    semanticAction: 'ACKNOWLEDGE_ALERT',
    targetType: 'AlertEvent',
    targetId: 'params.id',
    captureDiff: false,
    critical: false,
  })
  @RequirePermissions('system:alert:ack')
  @ApiOperation({ summary: '确认告警' })
  acknowledgeAlert(
    @Param('id') id: string,
    @Request() request: any,
    @Body() dto: AcknowledgeAlertDto,
  ) {
    return this.systemLogsService.acknowledgeAlert(
      Number(id),
      dto,
      Number(request.user?.userId ?? request.user?.sub),
    );
  }

  @Get('archives')
  @RequirePermissions('system:log-archive:view')
  @ApiOperation({ summary: '日志归档清单' })
  findArchives(@Query() query: PagedTimeRangeDto) {
    return this.systemLogsService.findArchives(query);
  }

  @Get('archives/:id')
  @RequirePermissions('system:log-archive:view')
  @ApiOperation({ summary: '日志归档详情' })
  findArchive(@Param('id') id: string) {
    return this.systemLogsService.findArchive(Number(id));
  }

  @Get('archives/:archiveId/download')
  @RequirePermissions('system:log-archive:view')
  @ApiOperation({ summary: '获取短时日志归档下载地址' })
  archiveDownload(@Param('archiveId') archiveId: string) {
    return this.requireArchiveDownloads().getDownload(archiveId, 'TENANT', this.requireTenantId());
  }

  @Post('archives/:archiveId/restore/stage')
  @Audit({
    module: 'system-logs', action: LogAction.CREATE, semanticAction: 'STAGE_LOG_RESTORE',
    targetType: 'LogArchiveManifest', targetId: 'params.archiveId', captureDiff: false, critical: true,
  })
  @RequirePermissions('system:log-archive:manage')
  @ApiOperation({ summary: '校验归档并写入恢复 staging' })
  stageArchiveRestore(@Param('archiveId') archiveId: string, @Request() request: any) {
    return this.requireArchiveService().stageRestore({
      archiveId,
      actorDomain: 'TENANT',
      tenantId: this.requireTenantId(),
      adminUserId: authenticatedUserId(request),
    });
  }

  @Post('archives/:archiveId/restore/merge')
  @Audit({
    module: 'system-logs', action: LogAction.CREATE, semanticAction: 'MERGE_LOG_RESTORE',
    targetType: 'LogArchiveManifest', targetId: 'params.archiveId', captureDiff: false, critical: true,
  })
  @RequirePermissions('system:log-archive:manage')
  @ApiOperation({ summary: '二次确认并幂等合并 staging 日志' })
  mergeArchiveRestore(
    @Param('archiveId') archiveId: string,
    @Request() request: any,
    @Body() dto: RequestLogRestoreDto,
  ) {
    return this.requireArchiveService().mergeRestore({
      archiveId,
      actorDomain: 'TENANT',
      tenantId: this.requireTenantId(),
      adminUserId: authenticatedUserId(request),
      reason: dto.reason,
    });
  }

  @Post('exports')
  @Audit({
    module: 'system-logs', action: LogAction.CREATE, semanticAction: 'REQUEST_LOG_EXPORT',
    targetType: 'LogExportFile', targetId: 'result.jobId', captureDiff: false, critical: false,
  })
  @RequirePermissions('system:log-export')
  @ApiOperation({ summary: '申请异步日志导出' })
  requestExport(@Request() request: any, @Body() dto: RequestLogExportDto) {
    return this.requireExportService().requestExport({
      actorDomain: 'TENANT',
      tenantId: this.requireTenantId(),
      logType: dto.logType,
      startTime: new Date(dto.startTime),
      endTime: new Date(dto.endTime),
      requestedByUserId: authenticatedUserId(request),
    });
  }

  @Get('exports/:jobId')
  @RequirePermissions('system:log-export')
  @ApiOperation({ summary: '查询日志导出任务' })
  exportStatus(@Param('jobId') jobId: string) {
    return this.requireExportService().getStatus(jobId, 'TENANT', this.requireTenantId());
  }

  @Get('exports/:jobId/download')
  @RequirePermissions('system:log-export')
  @ApiOperation({ summary: '获取短时日志导出下载地址' })
  exportDownload(@Param('jobId') jobId: string) {
    return this.requireExportService().getDownload(jobId, 'TENANT', this.requireTenantId());
  }

  private requireTenantId(): number {
    if (!this.tenantContext) throw new Error('租户上下文服务不可用');
    return this.tenantContext.requireTenantId();
  }

  private requireArchiveService(): LogArchiveService {
    if (!this.archiveService) throw new Error('日志归档服务不可用');
    return this.archiveService;
  }

  private requireExportService(): LogExportService {
    if (!this.exportService) throw new Error('日志导出服务不可用');
    return this.exportService;
  }

  private requireArchiveDownloads(): LogArchiveDownloadService {
    if (!this.archiveDownloads) throw new Error('日志归档下载服务不可用');
    return this.archiveDownloads;
  }
}

function parseErrorSource(value: string): ErrorSource {
  if (value === 'backend' || value === 'frontend') return value;
  throw new BadRequestException('异常日志来源无效');
}

function authenticatedUserId(request: any): number {
  const userId = Number(request.user?.userId ?? request.user?.sub);
  if (!Number.isInteger(userId) || userId <= 0) throw new BadRequestException('管理员标识无效');
  return userId;
}
