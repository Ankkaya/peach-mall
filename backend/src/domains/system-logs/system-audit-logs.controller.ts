import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '@/auth/guards/permissions.guard';
import { RequirePermissions } from '@/auth/decorators/permissions.decorator';
import { QueryLoginLogDto } from './dto/query-login-log.dto';
import { QueryOperationLogDto } from './dto/query-operation-log.dto';
import { SystemLogsService } from './system-logs.service';

@ApiTags('后台接口/系统日志')
@Controller('system-logs')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@ApiBearerAuth()
export class SystemAuditLogsController {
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
}
