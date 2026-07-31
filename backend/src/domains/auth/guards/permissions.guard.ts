import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';

const LEGACY_LOG_READ_PERMISSION = 'system:log:view';
const LEGACY_LOG_READ_ALIASES = new Set([
  'system:observability:overview',
  'system:audit:view',
  'system:login-log:view',
  'system:access-log:view',
  'system:error-log:view',
  'system:job-log:view',
  'system:alert:view',
  'system:log-archive:view',
]);

function hasPermissions(granted: Set<string>, required: string[]): boolean {
  return required.every((permission) =>
    granted.has(permission)
    || (LEGACY_LOG_READ_ALIASES.has(permission) && granted.has(LEGACY_LOG_READ_PERMISSION)),
  );
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: TenantPrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredPermissions?.length) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const userId = request.user?.userId ?? request.user?.sub;

    if (!userId) {
      throw new ForbiddenException('缺少用户身份');
    }

    const grantedMenus = await this.prisma.tenantMenuGrant.findMany({
      where: { systemMenu: { is: { deletedAt: null, isEnabled: true } } },
      include: { systemMenu: { select: { id: true, path: true, permission: true } } },
    });
    const grantedPermissions = new Set<string>();
    for (const { systemMenu: menu } of grantedMenus) {
      if (menu.permission) {
        grantedPermissions.add(menu.permission);
      }
      if (menu.path) {
        grantedPermissions.add(menu.path);
      }
    }

    if (!hasPermissions(grantedPermissions, requiredPermissions)) {
      throw new ForbiddenException('当前租户未开通该权限');
    }

    const user = await this.prisma.user.findFirst({
      where: this.prisma.withTenantWhere({ id: userId, deletedAt: null }),
      include: {
        roles: {
          where: { deletedAt: null },
          select: { id: true, code: true },
        },
      },
    });

    if (!user) {
      throw new ForbiddenException('用户不存在或已禁用');
    }

    if (user.roles.some((role) => role.code === 'admin')) {
      request.user.permissions = Array.from(grantedPermissions);
      return true;
    }

    const roleGrants = await this.prisma.roleMenuGrant.findMany({
      where: {
        roleId: { in: user.roles.map((role) => role.id) },
        systemMenu: { is: { deletedAt: null, isEnabled: true } },
      },
      include: { systemMenu: { select: { path: true, permission: true } } },
    });
    const ownedPermissions = new Set<string>();
    for (const { systemMenu: menu } of roleGrants) {
      if (menu.permission) {
        ownedPermissions.add(menu.permission);
      }
      if (menu.path) {
        ownedPermissions.add(menu.path);
      }
    }

    const allowed = hasPermissions(ownedPermissions, requiredPermissions);
    if (!allowed) {
      throw new ForbiddenException('没有权限执行该操作');
    }

    request.user.permissions = Array.from(ownedPermissions);
    return true;
  }
}
