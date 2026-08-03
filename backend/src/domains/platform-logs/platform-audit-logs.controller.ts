import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePlatformPermissions } from '@/domains/platform-auth/decorators/platform-permissions.decorator';
import { PlatformJwtAuthGuard } from '@/domains/platform-auth/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '@/domains/platform-auth/guards/platform-permissions.guard';
import { QueryLoginLogDto } from '@/domains/system-logs/dto/query-login-log.dto';
import { QueryOperationLogDto } from '@/domains/system-logs/dto/query-operation-log.dto';
import { PlatformLogsService } from './platform-logs.service';

@ApiTags('平台接口/日志管理')
@Controller('platform/logs')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
@ApiBearerAuth()
export class PlatformAuditLogsController {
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
}
