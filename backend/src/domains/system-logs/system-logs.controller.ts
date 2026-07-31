import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Request,
  UseGuards,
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
import { type ErrorSource, SystemLogsService } from './system-logs.service';

@ApiTags('后台接口/系统日志')
@Controller('system-logs')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@ApiBearerAuth()
export class SystemLogsController {
  constructor(private readonly systemLogsService: SystemLogsService) {}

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
}

function parseErrorSource(value: string): ErrorSource {
  if (value === 'backend' || value === 'frontend') return value;
  throw new BadRequestException('异常日志来源无效');
}
