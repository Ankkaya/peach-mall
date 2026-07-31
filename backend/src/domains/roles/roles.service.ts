import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { RoleVo, RoleWithMenusVo } from '@/roles/vo';
import { AuditEventFactory } from '@/common/observability/audit/audit-event.factory';
import { AuditOutboxService } from '@/common/observability/audit/audit-outbox.service';
import type { TenantPrismaTransactionClient } from '@/infrastructure/prisma/tenant-prisma.service';
import { LogAction } from '@prisma/client';

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: TenantPrismaService,
    private readonly auditOutbox: AuditOutboxService,
    private readonly auditEvents: AuditEventFactory,
  ) {}

  async create(createRoleDto: CreateRoleDto) {
    const { menuIds, ...roleData } = createRoleDto;
    const tenantId = this.prisma.requireTenantId();
    const uniqueMenuIds = this.uniqueIds(menuIds ?? []);
    const role = await this.prisma.runInTransaction(async (tx) => {
      const existingRole = await tx.role.findFirst({
        where: { code: createRoleDto.code, deletedAt: null },
      });
      if (existingRole) throw new ConflictException('角色编码已存在');
      if (menuIds) await this.ensureTenantMenusWithClient(tx, uniqueMenuIds);
      const created = await tx.role.create({ data: { ...roleData, tenantId } });
      if (menuIds) {
        await this.replaceRoleMenuGrantsInTransaction(tx, tenantId, created.id, uniqueMenuIds);
      }
      await this.appendRoleAudit(tx, tenantId, {
        semanticAction: 'CREATE_ROLE',
        targetId: created.id,
        beforeValue: undefined,
        afterValue: { ...this.roleAuditState(created), systemMenuIds: uniqueMenuIds },
        action: LogAction.CREATE,
      });
      return created;
    });
    return RoleVo.fromEntity(role);
  }

  async findAll() {
    const roles = await this.prisma.role.findMany({
      where: { deletedAt: null },
      include: {
        users: {
          where: { deletedAt: null },
          select: { id: true, name: true, email: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return RoleVo.fromEntities(roles);
  }

  async findOne(id: number) {
    const role = await this.prisma.role.findFirst({
      where: { id, deletedAt: null },
      include: {
        users: {
          where: { deletedAt: null },
          select: { id: true, name: true, email: true },
        },
      },
    });
    if (!role) throw new NotFoundException('角色不存在');
    return RoleWithMenusVo.fromEntity({ ...role, menus: await this.loadRoleMenus(role) });
  }

  async update(id: number, updateRoleDto: UpdateRoleDto) {
    const { menuIds, ...roleData } = updateRoleDto;
    const tenantId = this.prisma.requireTenantId();
    const uniqueMenuIds = this.uniqueIds(menuIds ?? []);
    const role = await this.prisma.runInTransaction(async (tx) => {
      const existingRole = await tx.role.findFirst({ where: { id, deletedAt: null } });
      if (!existingRole) throw new NotFoundException('角色不存在');
      if (updateRoleDto.code && updateRoleDto.code !== existingRole.code) {
        const duplicateRole = await tx.role.findFirst({
          where: { code: updateRoleDto.code, deletedAt: null, NOT: { id } },
        });
        if (duplicateRole) throw new ConflictException('角色编码已存在');
      }
      if (menuIds) await this.ensureTenantMenusWithClient(tx, uniqueMenuIds);
      const beforeGrants = menuIds
        ? await tx.roleMenuGrant.findMany({ where: { roleId: id }, select: { systemMenuId: true } })
        : [];
      const updated = await tx.role.update({ where: { id }, data: roleData });
      if (menuIds) {
        await this.replaceRoleMenuGrantsInTransaction(tx, tenantId, id, uniqueMenuIds);
      }
      await this.appendRoleAudit(tx, tenantId, {
        semanticAction: menuIds ? 'UPDATE_ROLE_GRANTS' : 'UPDATE_ROLE',
        targetId: id,
        beforeValue: {
          ...this.roleAuditState(existingRole),
          ...(menuIds ? { systemMenuIds: beforeGrants.map((grant) => grant.systemMenuId).sort((a, b) => a - b) } : {}),
        },
        afterValue: {
          ...this.roleAuditState(updated),
          ...(menuIds ? { systemMenuIds: uniqueMenuIds } : {}),
        },
        action: LogAction.UPDATE,
      });
      return updated;
    });
    return RoleVo.fromEntity(role);
  }

  async remove(id: number) {
    const role = await this.findOne(id);
    if (role.code === 'admin') throw new ConflictException('不能删除系统默认角色');
    await this.prisma.roleMenuGrant.deleteMany({ where: { roleId: id } });
    await this.prisma.role.update({ where: { id }, data: { deletedAt: new Date() } });
    return role;
  }

  async removeMany(ids: number[]) {
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.length === 0) return { count: 0, ids: [] };

    const roles = await this.prisma.role.findMany({
      where: { id: { in: uniqueIds }, deletedAt: null },
    });
    if (roles.length !== uniqueIds.length) {
      throw new NotFoundException('部分角色不存在或已删除');
    }
    if (roles.some((role) => role.code === 'admin')) {
      throw new ConflictException('不能删除系统默认角色');
    }

    await this.prisma.roleMenuGrant.deleteMany({ where: { roleId: { in: uniqueIds } } });
    const result = await this.prisma.role.updateMany({
      where: { id: { in: uniqueIds }, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    return { count: result.count, ids: uniqueIds };
  }

  async findByCode(code: string) {
    const role = await this.prisma.role.findFirst({ where: { code, deletedAt: null } });
    if (!role) return null;
    return RoleWithMenusVo.fromEntity({ ...role, menus: await this.loadRoleMenus(role) });
  }

  async findRolesByUserId(userId: number) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      include: {
        roles: { where: { deletedAt: null } },
      },
    });
    const roles = user?.roles ?? [];
    return Promise.all(
      roles.map(async (role) =>
        RoleWithMenusVo.fromEntity({ ...role, menus: await this.loadRoleMenus(role) }),
      ),
    );
  }

  async getRoleMenus(roleId: number, format = 'tree') {
    const role = await this.prisma.role.findFirst({ where: { id: roleId, deletedAt: null } });
    if (!role) throw new NotFoundException('角色不存在');
    const menus = await this.loadRoleMenus(role);
    return format === 'flat' ? menus : this.buildTree(menus);
  }

  async assignMenus(roleId: number, menuIds: number[]) {
    const tenantId = this.prisma.requireTenantId();
    const uniqueMenuIds = Array.from(new Set(menuIds)).sort((a, b) => a - b);
    const role = await this.prisma.runInTransaction(async (tx) => {
      const existing = await tx.role.findFirst({ where: { id: roleId, deletedAt: null } });
      if (!existing) throw new NotFoundException('角色不存在');
      await this.ensureTenantMenusWithClient(tx, uniqueMenuIds);
      const beforeGrants = await tx.roleMenuGrant.findMany({
        where: { roleId },
        select: { systemMenuId: true },
      });
      await tx.roleMenuGrant.deleteMany({ where: { roleId } });
      if (uniqueMenuIds.length > 0) {
        await tx.roleMenuGrant.createMany({
          data: uniqueMenuIds.map((systemMenuId) => ({ tenantId, roleId, systemMenuId })),
          skipDuplicates: true,
        });
      }
      await this.appendRoleAudit(tx, tenantId, {
        semanticAction: 'UPDATE_ROLE_GRANTS',
        targetId: roleId,
        beforeValue: {
          id: roleId,
          systemMenuIds: beforeGrants.map((grant) => grant.systemMenuId).sort((a, b) => a - b),
        },
        afterValue: { id: roleId, systemMenuIds: uniqueMenuIds },
        action: LogAction.UPDATE,
      });
      return existing;
    });
    return RoleWithMenusVo.fromEntity({ ...role, menus: await this.loadRoleMenus(role) });
  }

  private async loadRoleMenus(role: { id: number; code: string }) {
    if (role.code === 'admin') {
      const grants = await this.prisma.tenantMenuGrant.findMany({
        where: { systemMenu: { is: { deletedAt: null, isEnabled: true } } },
        include: { systemMenu: true },
        orderBy: { systemMenu: { order: 'asc' } },
      });
      return grants.map((grant) => ({ ...grant.systemMenu, isTenantGranted: true }));
    }

    const grants = await this.prisma.roleMenuGrant.findMany({
      where: {
        roleId: role.id,
        systemMenu: { is: { deletedAt: null, isEnabled: true } },
      },
      include: { systemMenu: true },
      orderBy: { systemMenu: { order: 'asc' } },
    });
    return grants.map((grant) => ({ ...grant.systemMenu, isTenantGranted: true }));
  }

  private async ensureTenantMenusWithClient(
    client: TenantPrismaTransactionClient,
    menuIds: number[],
  ) {
    if (menuIds.length === 0) return;
    const grantedCount = await client.tenantMenuGrant.count({
      where: {
        systemMenuId: { in: menuIds },
        systemMenu: { is: { deletedAt: null, isEnabled: true } },
      },
    });
    if (grantedCount !== menuIds.length) {
      throw new ForbiddenException('不能分配租户未开通的功能权限');
    }
  }

  private async replaceRoleMenuGrantsInTransaction(
    tx: TenantPrismaTransactionClient,
    tenantId: number,
    roleId: number,
    menuIds: number[],
  ) {
    await tx.roleMenuGrant.deleteMany({ where: { roleId } });
    if (menuIds.length > 0) {
      await tx.roleMenuGrant.createMany({
        data: menuIds.map((systemMenuId) => ({ tenantId, roleId, systemMenuId })),
        skipDuplicates: true,
      });
    }
  }

  private appendRoleAudit(
    tx: TenantPrismaTransactionClient,
    tenantId: number,
    input: {
      semanticAction: string;
      targetId: number;
      beforeValue: unknown;
      afterValue: unknown;
      action: LogAction;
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
      module: 'roles',
      action: input.action,
      semanticAction: input.semanticAction,
      targetType: 'Role',
      targetId: 'params.id',
      captureDiff: true,
      critical: true,
    });
    return this.auditOutbox.append(tx, event);
  }

  private roleAuditState(role: any) {
    return {
      id: role.id,
      code: role.code,
      name: role.name,
      description: role.description,
    };
  }

  private uniqueIds(ids: number[]) {
    return Array.from(new Set(ids)).sort((a, b) => a - b);
  }

  private buildTree(menus: any[]): any[] {
    const menuMap = new Map<number, any>();
    const roots: any[] = [];
    menus.forEach((menu) => menuMap.set(menu.id, { ...menu, children: [] }));
    menus.forEach((menu) => {
      const node = menuMap.get(menu.id);
      const parent = menu.parentId ? menuMap.get(menu.parentId) : undefined;
      if (parent) parent.children.push(node);
      else roots.push(node);
    });
    return roots;
  }
}
