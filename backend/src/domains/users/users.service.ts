import { Injectable, ConflictException, NotFoundException } from '@nestjs/common';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { IconAssetsService } from '@/infrastructure/icon-assets/icon-assets.service';
import { QuotaService } from '@/domains/saas/quota.service';
import { AuditEventFactory } from '@/common/observability/audit/audit-event.factory';
import { AuditOutboxService } from '@/common/observability/audit/audit-outbox.service';
import type { TenantPrismaTransactionClient } from '@/infrastructure/prisma/tenant-prisma.service';
import { LogAction } from '@prisma/client';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { QueryUserDto } from './dto/query-user.dto';
import { UserVo, UserWithRolesVo } from '@/users/vo';
import * as bcrypt from 'bcrypt';

@Injectable()
export class UsersService {
  constructor(
    private prisma: TenantPrismaService,
    private readonly iconAssetsService: IconAssetsService,
    private readonly quotaService: QuotaService,
    private readonly auditOutbox: AuditOutboxService,
    private readonly auditEvents: AuditEventFactory,
  ) {}

  async create(createUserDto: CreateUserDto) {
    await this.quotaService.assertCanCreateUser();

    // 检查用户名是否存在（排除已删除的用户）
    const existingUser = await this.prisma.user.findFirst({
      where: this.prisma.withTenantWhere({
        username: createUserDto.username,
        deletedAt: null 
      }),
    });

    if (existingUser) {
      throw new ConflictException('用户名已存在');
    }

    // 检查邮箱是否存在（如果提供了邮箱，排除已删除的用户）
    if (createUserDto.email) {
      const existingEmail = await this.prisma.user.findFirst({
        where: this.prisma.withTenantWhere({
          email: createUserDto.email,
          deletedAt: null 
        }),
      });
      if (existingEmail) {
        throw new ConflictException('邮箱已被使用');
      }
    }

    const hashedPassword = await bcrypt.hash(createUserDto.password, 10);

    const user = await this.prisma.user.create({
      data: this.prisma.withTenantData({
        ...createUserDto,
        password: hashedPassword,
      }),
    });

    return UserVo.fromEntity(user);
  }

  async findByUsername(username: string) {
    return this.prisma.user.findFirst({
      where: this.prisma.withTenantWhere({
        username,
        deletedAt: null,
        isEnabled: true,
      }),
    });
  }

  /** Authentication-only lookup keeps disabled accounts distinguishable for
   * internal security reasons while callers still return a generic error. */
  async findForAuthentication(username: string) {
    return this.prisma.user.findFirst({
      where: this.prisma.withTenantWhere({ username, deletedAt: null }),
    });
  }

  async findByEmail(email: string) {
    return this.prisma.user.findFirst({
      where: this.prisma.withTenantWhere({
        email,
        deletedAt: null,
      }),
    });
  }

  async findById(id: number) {
    const tenantId = this.prisma.requireTenantId();
    const user = await this.prisma.user.findFirst({
      where: this.prisma.withTenantWhere({
        id,
        deletedAt: null,
        isEnabled: true,
      }),
      include: {
        roles: {
          where: { tenantId, deletedAt: null },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('用户不存在');
    }

    return UserWithRolesVo.fromEntity(await this.withOwnerFlag(user));
  }

  async findAll(query: QueryUserDto = {}) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 10;
    const keyword = query.keyword?.trim();
    const where = this.prisma.withTenantWhere({
      deletedAt: null,
      ...(query.isEnabled !== undefined ? { isEnabled: query.isEnabled } : {}),
      ...(query.roleId ? { roles: { some: { id: query.roleId, deletedAt: null } } } : {}),
      ...(keyword ? {
        OR: [
          { username: { contains: keyword, mode: 'insensitive' as const } },
          { name: { contains: keyword, mode: 'insensitive' as const } },
          { email: { contains: keyword, mode: 'insensitive' as const } },
        ],
      } : {}),
    });
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        include: { roles: { where: { deletedAt: null } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);
    const ownerUserId = await this.prisma.getTenantOwnerId();
    return {
      items: users.map((user) => UserWithRolesVo.fromEntity({
        ...user,
        isTenantOwner: user.id === ownerUserId,
      })),
      total,
      page,
      pageSize,
    };
  }

  async update(id: number, updateUserDto: UpdateUserDto) {
    const tenantId = this.prisma.requireTenantId();
    const data: any = { ...updateUserDto };
    if (updateUserDto.password) {
      data.password = await bcrypt.hash(updateUserDto.password, 10);
    }
    return this.prisma.runInTransaction(async (tx) => {
      const existingUser = await tx.user.findFirst({
        where: { id, deletedAt: null },
      });
      if (!existingUser) {
        throw new NotFoundException('用户不存在');
      }
      if (updateUserDto.email && updateUserDto.email !== existingUser.email) {
        const duplicateEmail = await tx.user.findFirst({
          where: { email: updateUserDto.email, deletedAt: null, NOT: { id } },
        });
        if (duplicateEmail) {
          throw new ConflictException('邮箱已被使用');
        }
      }
      const user = await tx.user.update({
        where: { id },
        data,
        include: { roles: { where: { deletedAt: null } } },
      });
      const passwordReset = Boolean(updateUserDto.password);
      await this.appendTenantAudit(tx, tenantId, {
        semanticAction: passwordReset ? 'RESET_PASSWORD' : 'UPDATE_USER',
        targetType: 'User',
        targetId: id,
        beforeValue: this.userAuditState(existingUser, passwordReset ? 'SET' : undefined),
        afterValue: this.userAuditState(user, passwordReset ? 'RESET' : undefined),
      });
      return UserWithRolesVo.fromEntity(user);
    });
  }

  async resetPassword(id: number, password: string) {
    const tenantId = this.prisma.requireTenantId();
    const passwordHash = await bcrypt.hash(password, 10);
    return this.prisma.runInTransaction(async (tx) => {
      const existingUser = await tx.user.findFirst({
        where: { id, deletedAt: null },
        include: { roles: { where: { deletedAt: null } } },
      });
      if (!existingUser) {
        throw new NotFoundException('用户不存在');
      }

      const user = await tx.user.update({
        where: { id },
        data: { password: passwordHash },
        include: {
          roles: { where: { deletedAt: null } },
        },
      });

      await this.appendTenantAudit(tx, tenantId, {
        semanticAction: 'RESET_PASSWORD',
        targetType: 'User',
        targetId: id,
        beforeValue: { id, passwordState: 'SET' },
        afterValue: { id, passwordState: 'RESET' },
      });

      return UserWithRolesVo.fromEntity(user);
    });
  }

  async remove(id: number) {
    await this.assertNotTenantOwner([id]);
    const user = await this.prisma.user.findFirst({
      where: this.prisma.withTenantWhere({
        id,
        deletedAt: null 
      }),
    });

    if (!user) {
      throw new NotFoundException('用户不存在');
    }

    // 检查是否是最后一个管理员（可选的业务逻辑）
    const adminRole = await this.prisma.role.findFirst({
      where: this.prisma.withTenantWhere({ code: 'admin', deletedAt: null }),
      include: { 
        users: {
          where: this.prisma.withTenantWhere({ deletedAt: null })
        } 
      },
    });

    if (adminRole && adminRole.users.length === 1 && adminRole.users[0].id === id) {
      throw new ConflictException('不能删除最后一个管理员');
    }

    // 软删除：更新 deletedAt 字段
    await this.prisma.user.update({
      where: this.prisma.withTenantWhere({ id }),
      data: { deletedAt: new Date() }
    });
    return { id, message: '用户已删除' };
  }

  async removeMany(ids: number[]) {
    const tenantId = this.prisma.requireTenantId();
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.length === 0) {
      return { count: 0, ids: [] };
    }
    await this.assertNotTenantOwner(uniqueIds);

    const users = await this.prisma.user.findMany({
      where: this.prisma.withTenantWhere({ id: { in: uniqueIds }, deletedAt: null }),
      include: {
        roles: {
          where: { tenantId, deletedAt: null },
        },
      },
    });

    if (users.length !== uniqueIds.length) {
      throw new NotFoundException('部分用户不存在或已删除');
    }

    const adminRole = await this.prisma.role.findFirst({
      where: this.prisma.withTenantWhere({ code: 'admin', deletedAt: null }),
      include: {
        users: {
          where: this.prisma.withTenantWhere({ deletedAt: null }),
          select: { id: true },
        },
      },
    });

    if (adminRole) {
      const deletingIds = new Set(uniqueIds);
      const remainingAdminCount = adminRole.users.filter(user => !deletingIds.has(user.id)).length;
      if (remainingAdminCount === 0 && users.some(user => user.roles.some(role => role.id === adminRole.id))) {
        throw new ConflictException('不能删除最后一个管理员');
      }
    }

    const result = await this.prisma.user.updateMany({
      where: this.prisma.withTenantWhere({ id: { in: uniqueIds }, deletedAt: null }),
      data: { deletedAt: new Date() },
    });

    return { count: result.count, ids: uniqueIds };
  }

  // 获取用户完整信息（包括角色）
  async findUserWithRoles(userId: number) {
    const tenantId = this.prisma.requireTenantId();
    const user = await this.prisma.user.findFirst({
      where: this.prisma.withTenantWhere({
        id: userId,
        deletedAt: null 
      }),
      include: {
        roles: {
          where: { tenantId, deletedAt: null },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('用户不存在');
    }

    return UserWithRolesVo.fromEntity(user);
  }

  // 为用户分配角色
  async assignRoles(userId: number, roleIds: number[]) {
    await this.assertNotTenantOwnerForRoleAssignment(userId);
    const tenantId = this.prisma.requireTenantId();
    const uniqueRoleIds = Array.from(new Set(roleIds)).sort((a, b) => a - b);
    return this.prisma.runInTransaction(async (tx) => {
      const user = await tx.user.findFirst({
        where: { id: userId, deletedAt: null },
        include: { roles: { where: { deletedAt: null }, select: { id: true } } },
      });
      if (!user) {
        throw new NotFoundException('用户不存在');
      }

      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          roles: { set: uniqueRoleIds.map((id) => ({ id })) },
        },
        include: {
          roles: { where: { deletedAt: null } },
        },
      });

      await this.appendTenantAudit(tx, tenantId, {
        semanticAction: 'ASSIGN_ROLES',
        targetType: 'User',
        targetId: userId,
        beforeValue: { id: userId, roleIds: user.roles.map((role) => role.id).sort((a, b) => a - b) },
        afterValue: { id: userId, roleIds: uniqueRoleIds },
      });
      return updated;
    });
  }

  // 获取用户角色
  async getUserRoles(userId: number) {
    const user = await this.prisma.user.findFirst({
      where: this.prisma.withTenantWhere({
        id: userId,
        deletedAt: null 
      }),
      include: {
        roles: {
          where: this.prisma.withTenantWhere({ deletedAt: null }),
        },
      },
    });

    if (!user) {
      throw new NotFoundException('用户不存在');
    }

    return user.roles;
  }

  // 获取用户菜单（聚合所有角色的菜单）
  async getUserMenus(userId: number, format: string = 'tree') {
    const user = await this.prisma.user.findFirst({
      where: this.prisma.withTenantWhere({
        id: userId,
        deletedAt: null 
      }),
      include: {
        roles: {
          where: { deletedAt: null },
          select: { id: true, code: true },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('用户不存在');
    }

    const grants = user.roles.some((role) => role.code === 'admin')
      ? await this.prisma.tenantMenuGrant.findMany({
          where: { systemMenu: { is: { deletedAt: null, isEnabled: true } } },
          include: { systemMenu: true },
          orderBy: { systemMenu: { order: 'asc' } },
        })
      : await this.prisma.roleMenuGrant.findMany({
          where: {
            roleId: { in: user.roles.map((role) => role.id) },
            systemMenu: { is: { deletedAt: null, isEnabled: true } },
          },
          include: { systemMenu: true },
          orderBy: { systemMenu: { order: 'asc' } },
        });
    const menuSet = new Map<number, any>();
    for (const grant of grants) {
      menuSet.set(grant.systemMenuId, {
        ...grant.systemMenu,
        isTenantGranted: true,
      });
    }
    const menus = [...menuSet.values()];

    // 根据格式返回
    if (format === 'flat') {
      const flatMenus = menus.map(menu => {
        const { children, ...rest } = menu;
        return rest;
      });
      return Promise.all(flatMenus.map(menu => this.attachIconUrl(menu)));
    }

    // 默认返回树形结构
    const treeMenus = this.buildTree(menus);
    return Promise.all(treeMenus.map(menu => this.attachIconUrl(menu)));
  }

  // 构建树形结构
  private buildTree(menus: any[]): any[] {
    const menuMap = new Map<number, any>();
    const roots: any[] = [];

    // 先建立映射
    menus.forEach((menu) => {
      menuMap.set(menu.id, { ...menu, children: [] });
    });

    // 构建树
    menus.forEach((menu) => {
      const menuNode = menuMap.get(menu.id);
      if (menu.parentId) {
        const parent = menuMap.get(menu.parentId);
        if (parent) {
          parent.children.push(menuNode);
        }
      } else {
        roots.push(menuNode);
      }
    });

    // 移除空数组字段
    const cleanMenu = (menu: any) => {
      if (menu.children.length === 0) {
        delete menu.children;
      } else {
        menu.children.forEach(cleanMenu);
      }
      delete menu.parent;
    };

    roots.forEach(cleanMenu);

    return roots;
  }

  private async attachIconUrl(menu: any): Promise<any> {
    const children = menu.children?.length
      ? await Promise.all(menu.children.map((child: any) => this.attachIconUrl(child)))
      : undefined;

    return {
      ...menu,
      iconUrl: await this.iconAssetsService.resolveIconUrl(menu.icon),
      ...(children ? { children } : {}),
    };
  }

  private async assertNotTenantOwner(userIds: number[]): Promise<void> {
    const ownerUserId = await this.prisma.getTenantOwnerId();
    if (ownerUserId !== null && userIds.includes(ownerUserId)) {
      throw new ConflictException('租户所有者不能删除');
    }
  }

  private async assertNotTenantOwnerForRoleAssignment(userId: number): Promise<void> {
    const ownerUserId = await this.prisma.getTenantOwnerId();
    if (ownerUserId === userId) {
      throw new ConflictException('租户所有者禁止重新分配角色');
    }
  }

  private async withOwnerFlag<T extends { id: number }>(
    user: T,
  ): Promise<T & { isTenantOwner: boolean }> {
    const ownerUserId = await this.prisma.getTenantOwnerId();
    return { ...user, isTenantOwner: user.id === ownerUserId };
  }

  private appendTenantAudit(
    tx: TenantPrismaTransactionClient,
    tenantId: number,
    input: {
      semanticAction: string;
      targetType: string;
      targetId: number;
      beforeValue: unknown;
      afterValue: unknown;
    },
  ) {
    const event = this.auditEvents.create({
      actorDomain: 'TENANT',
      tenantId,
      success: true,
      params: { id: input.targetId },
      beforeValue: input.beforeValue,
      afterValue: input.afterValue,
    }, {
      module: 'users',
      action: LogAction.UPDATE,
      semanticAction: input.semanticAction,
      targetType: input.targetType,
      targetId: 'params.id',
      captureDiff: true,
      critical: true,
      excludePaths: ['password'],
    });
    return this.auditOutbox.append(tx, event);
  }

  private userAuditState(user: any, passwordState?: 'SET' | 'RESET') {
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      isEnabled: user.isEnabled,
      ...(passwordState ? { passwordState } : {}),
    };
  }

}
