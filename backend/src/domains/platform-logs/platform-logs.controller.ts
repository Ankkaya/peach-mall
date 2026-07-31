import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePlatformPermissions } from '@/domains/platform-auth/decorators/platform-permissions.decorator';
import { PlatformJwtAuthGuard } from '@/domains/platform-auth/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '@/domains/platform-auth/guards/platform-permissions.guard';
import { QueryAlertDto } from '@/domains/system-logs/dto/query-alert.dto';
import { QueryErrorLogDto } from '@/domains/system-logs/dto/query-error-log.dto';
import { QueryLoginLogDto } from '@/domains/system-logs/dto/query-login-log.dto';
import { QueryOperationLogDto } from '@/domains/system-logs/dto/query-operation-log.dto';
import { PlatformLogsService } from './platform-logs.service';

@ApiTags('平台接口/日志管理')
@Controller('platform/logs')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
@ApiBearerAuth()
export class PlatformLogsController {
  constructor(private readonly service: PlatformLogsService) {}

  @Get('operations')
  @RequirePlatformPermissions('platform:log:audit:view')
  @ApiOperation({ summary: '平台操作审计日志列表' })
  findOperationLogs(@Query() query: QueryOperationLogDto) {
    return this.service.findOperationLogs(query);
  }

  @Get('operations/:id')
  @RequirePlatformPermissions('platform:log:audit:view')
  @ApiOperation({ summary: '平台操作审计日志详情' })
  findOperationLog(@Param('id') id: string) {
    return this.service.findOperationLog(Number(id));
  }

  @Get('logins')
  @RequirePlatformPermissions('platform:log:login:view')
  @ApiOperation({ summary: '平台登录安全日志列表' })
  findLoginLogs(@Query() query: QueryLoginLogDto) {
    return this.service.findLoginLogs(query);
  }

  @Get('logins/:id')
  @RequirePlatformPermissions('platform:log:login:view')
  @ApiOperation({ summary: '平台登录安全日志详情' })
  findLoginLog(@Param('id') id: string) {
    return this.service.findLoginLog(Number(id));
  }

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
}
