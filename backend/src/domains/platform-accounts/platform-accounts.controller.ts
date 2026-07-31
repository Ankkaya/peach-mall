import { Body, Controller, Delete, Get, Param, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PlatformJwtAuthGuard } from '@/domains/platform-auth/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '@/domains/platform-auth/guards/platform-permissions.guard';
import { RequirePlatformPermissions } from '@/domains/platform-auth/decorators/platform-permissions.decorator';
import { CreatePlatformAccountDto } from './dto/create-platform-account.dto';
import { ResetPlatformAccountPasswordDto } from './dto/reset-platform-account-password.dto';
import { UpdatePlatformAccountDto } from './dto/update-platform-account.dto';
import { PlatformAccountsService } from './platform-accounts.service';
import { Audit } from '@/common/observability/audit/audit.decorator';
import { LogAction } from '@prisma/client';

@ApiTags('平台接口/平台账号管理')
@Controller('platform/accounts')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
@ApiBearerAuth()
export class PlatformAccountsController {
  constructor(private readonly accountsService: PlatformAccountsService) {}

  @Get()
  @RequirePlatformPermissions('platform:account:view')
  @ApiOperation({ summary: '平台账号列表' })
  findAll() {
    return this.accountsService.findAll();
  }

  @Post()
  @Audit({ module: 'platform-accounts', action: LogAction.CREATE, semanticAction: 'CREATE_PLATFORM_ACCOUNT', targetType: 'PlatformUser', targetId: 'result.id', captureDiff: true, critical: true, excludePaths: ['password'] })
  @RequirePlatformPermissions('platform:account:create')
  @ApiOperation({ summary: '创建平台账号' })
  create(@Request() req, @Body() dto: CreatePlatformAccountDto) {
    return this.accountsService.create(dto, req.user);
  }

  @Patch(':id')
  @Audit({ module: 'platform-accounts', action: LogAction.UPDATE, semanticAction: 'UPDATE_PLATFORM_ACCOUNT', targetType: 'PlatformUser', targetId: 'params.id', captureDiff: true, critical: true, excludePaths: ['password'] })
  @RequirePlatformPermissions('platform:account:update')
  @ApiOperation({ summary: '更新平台账号' })
  update(@Param('id') id: string, @Request() req, @Body() dto: UpdatePlatformAccountDto) {
    return this.accountsService.update(+id, req.user, dto);
  }

  @Patch(':id/password')
  @Audit({ module: 'platform-accounts', action: LogAction.UPDATE, semanticAction: 'RESET_PLATFORM_PASSWORD', targetType: 'PlatformUser', targetId: 'params.id', captureDiff: true, critical: true, excludePaths: ['password'] })
  @RequirePlatformPermissions('platform:account:reset-password')
  @ApiOperation({ summary: '重置平台账号密码' })
  resetPassword(
    @Param('id') id: string,
    @Request() req,
    @Body() dto: ResetPlatformAccountPasswordDto,
  ) {
    return this.accountsService.resetPassword(+id, dto.password, req.user);
  }

  @Delete(':id')
  @Audit({ module: 'platform-accounts', action: LogAction.DELETE, semanticAction: 'DELETE_PLATFORM_ACCOUNT', targetType: 'PlatformUser', targetId: 'params.id', captureDiff: true, critical: true })
  @RequirePlatformPermissions('platform:account:delete')
  @ApiOperation({ summary: '删除平台账号' })
  remove(@Param('id') id: string, @Request() req) {
    return this.accountsService.remove(+id, req.user);
  }
}
