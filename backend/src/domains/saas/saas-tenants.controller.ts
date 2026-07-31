import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PlatformJwtAuthGuard } from '@/domains/platform-auth/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '@/domains/platform-auth/guards/platform-permissions.guard';
import { RequirePlatformPermissions } from '@/domains/platform-auth/decorators/platform-permissions.decorator';
import { CreateTenantDto } from './dto/create-tenant.dto';
import { UpdateTenantMenuGrantsDto } from './dto/update-tenant-menu-grants.dto';
import { UpdateTenantDto } from './dto/update-tenant.dto';
import { CreateTenantAdminDto } from './dto/create-tenant-admin.dto';
import { UpdateTenantAdminDto } from './dto/update-tenant-admin.dto';
import { ResetTenantAdminPasswordDto } from './dto/reset-tenant-admin-password.dto';
import { ChangeTenantOwnerDto } from './dto/change-tenant-owner.dto';
import { Audit } from '@/common/observability/audit/audit.decorator';
import { LogAction } from '@prisma/client';
import { SaasTenantsService } from './saas-tenants.service';
import { TenantAdminsService } from './tenant-admins.service';

@ApiTags('平台接口/租户管理')
@Controller('platform/tenants')
@UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
@ApiBearerAuth()
export class SaasTenantsController {
  constructor(
    private readonly tenantsService: SaasTenantsService,
    private readonly tenantAdminsService: TenantAdminsService,
  ) {}

  @Post()
  @RequirePlatformPermissions('platform:tenant:create')
  @ApiOperation({ summary: '创建租户并初始化默认数据' })
  create(@Body() dto: CreateTenantDto) {
    return this.tenantsService.create(dto);
  }

  @Get()
  @RequirePlatformPermissions('platform:tenant:view')
  @ApiOperation({ summary: '租户列表' })
  findAll() {
    return this.tenantsService.findAll();
  }

  @Get(':id/admins')
  @RequirePlatformPermissions('platform:tenant:admin:view')
  @ApiOperation({ summary: '租户管理员账号列表' })
  findAdmins(@Param('id') id: string) {
    return this.tenantAdminsService.findAll(+id);
  }

  @Post(':id/admins')
  @Audit({ module: 'tenant-admins', action: LogAction.CREATE, semanticAction: 'TENANT_BYPASS', targetType: 'TenantAdmin', targetId: 'result.id', captureDiff: true, critical: true, excludePaths: ['password'] })
  @RequirePlatformPermissions('platform:tenant:admin:create')
  @ApiOperation({ summary: '创建租户管理员账号' })
  createAdmin(@Param('id') id: string, @Body() dto: CreateTenantAdminDto) {
    return this.tenantAdminsService.create(+id, dto);
  }

  @Patch(':id/admins/:userId')
  @Audit({ module: 'tenant-admins', action: LogAction.UPDATE, semanticAction: 'TENANT_BYPASS', targetType: 'TenantAdmin', targetId: 'params.userId', captureDiff: true, critical: true })
  @RequirePlatformPermissions('platform:tenant:admin:update')
  @ApiOperation({ summary: '更新租户管理员账号' })
  updateAdmin(
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: UpdateTenantAdminDto,
  ) {
    return this.tenantAdminsService.update(+id, +userId, dto);
  }

  @Patch(':id/admins/:userId/password')
  @Audit({ module: 'tenant-admins', action: LogAction.UPDATE, semanticAction: 'TENANT_BYPASS', targetType: 'User', targetId: 'params.userId', captureDiff: true, critical: true, excludePaths: ['password'] })
  @RequirePlatformPermissions('platform:tenant:admin:reset-password')
  @ApiOperation({ summary: '重置租户管理员密码' })
  resetAdminPassword(
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: ResetTenantAdminPasswordDto,
  ) {
    return this.tenantAdminsService.resetPassword(+id, +userId, dto.password);
  }

  @Get(':id/menus')
  @RequirePlatformPermissions('platform:tenant:permissions')
  @ApiOperation({ summary: '租户功能授权目录' })
  findMenus(@Param('id') id: string) {
    return this.tenantsService.findMenus(+id);
  }

  @Patch(':id/menus')
  @Audit({ module: 'saas-tenants', action: LogAction.UPDATE, semanticAction: 'UPDATE_TENANT_MENU_GRANTS', targetType: 'Tenant', targetId: 'params.id', captureDiff: true, critical: true })
  @RequirePlatformPermissions('platform:tenant:permissions')
  @ApiOperation({ summary: '更新租户功能授权范围' })
  updateMenuGrants(@Param('id') id: string, @Body() dto: UpdateTenantMenuGrantsDto) {
    return this.tenantsService.updateMenuGrants(+id, dto.menuIds);
  }

  @Get(':id')
  @RequirePlatformPermissions('platform:tenant:view')
  @ApiOperation({ summary: '租户详情' })
  findOne(@Param('id') id: string) {
    return this.tenantsService.findOne(+id);
  }

  @Patch(':id')
  @Audit({ module: 'saas-tenants', action: LogAction.UPDATE, semanticAction: 'UPDATE_TENANT', targetType: 'Tenant', targetId: 'params.id', captureDiff: true, critical: true })
  @RequirePlatformPermissions('platform:tenant:update')
  @ApiOperation({ summary: '更新租户' })
  update(@Param('id') id: string, @Body() dto: UpdateTenantDto) {
    return this.tenantsService.update(+id, dto);
  }

  @Delete(':id')
  @Audit({ module: 'saas-tenants', action: LogAction.DELETE, semanticAction: 'UPDATE_TENANT_STATUS', targetType: 'Tenant', targetId: 'params.id', captureDiff: true, critical: true })
  @RequirePlatformPermissions('platform:tenant:delete')
  @ApiOperation({ summary: '删除租户' })
  remove(@Param('id') id: string) {
    return this.tenantsService.remove(+id);
  }

  @Patch(':id/owner')
  @Audit({ module: 'saas-tenants', action: LogAction.UPDATE, semanticAction: 'CHANGE_TENANT_OWNER', targetType: 'Tenant', targetId: 'params.id', captureDiff: true, critical: true })
  @RequirePlatformPermissions('platform:tenant:owner')
  @ApiOperation({ summary: '变更租户所有者' })
  changeOwner(@Param('id') id: string, @Body() dto: ChangeTenantOwnerDto) {
    return this.tenantsService.changeOwner(+id, dto.ownerUserId);
  }
}
