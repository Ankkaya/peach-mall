import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  PlatformPrismaService,
  type PlatformAuditedTenantBypassTransactionClient,
  type PlatformTenantBypassTransactionClient,
} from '@/infrastructure/prisma/platform-prisma.service';
import { AuditEventFactory } from '@/common/observability/audit/audit-event.factory';
import { AuditOutboxService } from '@/common/observability/audit/audit-outbox.service';
import { LogAction } from '@prisma/client';
import { CreateTenantDto } from './dto/create-tenant.dto';
import { UpdateTenantDto } from './dto/update-tenant.dto';
import { TenantBootstrapService } from './tenant-bootstrap.service';
import { toTenantVo } from './saas-presenter';

type SystemMenuCatalogItem = {
  id: number;
  parentId: number | null;
  order: number;
};

@Injectable()
export class SaasTenantsService {
  constructor(
    private readonly prisma: PlatformPrismaService,
    private readonly tenantBootstrap: TenantBootstrapService,
    private readonly auditOutbox: AuditOutboxService,
    private readonly auditEvents: AuditEventFactory,
  ) {}

  create(dto: CreateTenantDto) {
    return this.tenantBootstrap.createTenant(dto);
  }

  async findAll() {
    const tenants = await this.prisma.runWithTenantBypass(
      this.bypassMetadata('findAll', 'List platform-managed tenants', [
        'Tenant',
        'TenantSubscription',
      ]),
      (client) => client.tenant.findMany({
        where: { deletedAt: null },
        include: { subscription: { include: { plan: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    );
    return tenants.map(toTenantVo);
  }

  async findOne(id: number) {
    const tenant = await this.prisma.runWithTenantBypass(
      this.bypassMetadata('findOne', 'Read a platform-managed tenant', [
        'Tenant',
        'TenantSubscription',
      ]),
      (client) => this.findTenant(client, id),
    );
    if (!tenant) {
      throw new NotFoundException('租户不存在');
    }
    return toTenantVo(tenant);
  }

  async findMenus(id: number) {
    const access = await this.prisma.runWithTenantBypass(
      this.bypassMetadata('findMenus', 'Read a tenant menu grant catalog', [
        'Tenant',
        'TenantSubscription',
        'SaasPlanMenuGrant',
        'TenantMenuGrant',
      ]),
      async (client) => {
        await this.ensureTenantExists(client, id);
        const [subscription, grants] = await Promise.all([
          client.tenantSubscription.findFirst({
            where: { tenantId: id, deletedAt: null },
            include: { plan: { include: { menuGrants: { select: { systemMenuId: true } } } } },
          }),
          client.tenantMenuGrant.findMany({
            where: { tenantId: id },
            select: { systemMenuId: true },
          }),
        ]);
        return { subscription, grants };
      },
    );
    const planMenuIds = access.subscription?.plan.menuGrants.map((grant) => grant.systemMenuId) ?? [];
    const menus = await this.prisma.systemMenu.findMany({
      where: { id: { in: planMenuIds }, deletedAt: null, isEnabled: true },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });
    const grantedIds = new Set(access.grants.map((grant) => grant.systemMenuId));
    return this.buildMenuTree(
      menus.map((menu) => ({ ...menu, isTenantGranted: grantedIds.has(menu.id) })),
    );
  }

  async updateMenuGrants(id: number, menuIds: number[]) {
    const menus = await this.prisma.systemMenu.findMany({
      where: { deletedAt: null, isEnabled: true },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });
    const uniqueIds = Array.from(new Set(menuIds));
    const menuById = new Map<number, SystemMenuCatalogItem>(
      menus.map((menu) => [menu.id, menu]),
    );
    if (uniqueIds.some((menuId) => !menuById.has(menuId))) {
      throw new NotFoundException('部分系统功能不存在或已停用');
    }
    const planMenuIds = await this.getTenantPlanMenuIds(id);
    if (uniqueIds.some((menuId) => !planMenuIds.has(menuId))) {
      throw new BadRequestException('租户功能授权不能超出当前订阅套餐范围');
    }
    const grantedMenuIds = this.expandMenuIdsWithAncestors(uniqueIds, menuById);

    await this.prisma.runWithTenantBypass(
      this.bypassMetadata(
        'updateMenuGrants',
        'Update a tenant menu grant ceiling and detach revoked role menus',
        ['Tenant', 'TenantMenuGrant', 'RoleMenuGrant'],
      ),
      async (client) => {
        return client.$transaction(async (tx) => {
          await this.ensureTenantExists(tx, id);
          const beforeGrants = await tx.tenantMenuGrant.findMany({
            where: { tenantId: id },
            select: { systemMenuId: true },
          });
          await tx.roleMenuGrant.deleteMany({
            where: {
              tenantId: id,
              ...(grantedMenuIds.length > 0
                ? { systemMenuId: { notIn: grantedMenuIds } }
                : {}),
            },
          });
          await tx.tenantMenuGrant.deleteMany({
            where: {
              tenantId: id,
              ...(grantedMenuIds.length > 0
                ? { systemMenuId: { notIn: grantedMenuIds } }
                : {}),
            },
          });
          if (grantedMenuIds.length > 0) {
            await tx.tenantMenuGrant.createMany({
              data: grantedMenuIds.map((systemMenuId) => ({ tenantId: id, systemMenuId })),
              skipDuplicates: true,
            });
          }
          await this.appendPlatformAudit(tx, {
            semanticAction: 'UPDATE_TENANT_MENU_GRANTS',
            targetId: id,
            targetType: 'Tenant',
            beforeValue: {
              id,
              systemMenuIds: beforeGrants
                .map((grant) => grant.systemMenuId)
                .sort((a, b) => a - b),
            },
            afterValue: { id, systemMenuIds: grantedMenuIds },
          });
        });
      },
    );

    const grantedIds = new Set(grantedMenuIds);
    return this.buildMenuTree(
      menus.map((menu) => ({ ...menu, isTenantGranted: grantedIds.has(menu.id) })),
    );
  }

  async update(id: number, dto: UpdateTenantDto) {
    const tenant = await this.prisma.runWithTenantBypass(
      this.bypassMetadata('update', 'Update a platform-managed tenant', [
        'Tenant',
        'TenantSubscription',
      ]),
      async (client) => {
        return client.$transaction(async (tx) => {
          const existing = await this.findTenant(tx, id);
          if (!existing) throw new NotFoundException('租户不存在');
          const updated = await tx.tenant.update({
            where: { id },
            data: {
              ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
              ...(dto.isEnabled !== undefined ? {
                isEnabled: dto.isEnabled,
                status: dto.isEnabled ? 'ACTIVE' : 'DISABLED',
              } : {}),
              ...(dto.contactName !== undefined ? { contactName: dto.contactName?.trim() || null } : {}),
              ...(dto.contactEmail !== undefined ? { contactEmail: dto.contactEmail?.trim() || null } : {}),
              ...(dto.contactPhone !== undefined ? { contactPhone: dto.contactPhone?.trim() || null } : {}),
              ...(dto.remark !== undefined ? { remark: dto.remark?.trim() || null } : {}),
            },
            include: { subscription: { include: { plan: true } } },
          });
          const statusChange = dto.isEnabled !== undefined;
          await this.appendPlatformAudit(tx, {
            semanticAction: statusChange ? 'UPDATE_TENANT_STATUS' : 'UPDATE_TENANT_PROFILE',
            targetId: id,
            targetType: 'Tenant',
            beforeValue: this.tenantAuditState(existing),
            afterValue: this.tenantAuditState(updated),
          });
          return updated;
        });
      },
    );
    return toTenantVo(tenant);
  }

  async remove(id: number) {
    await this.prisma.runWithTenantBypass(
      this.bypassMetadata('remove', 'Soft-delete a platform-managed tenant', ['Tenant']),
      async (client) => {
        await client.$transaction(async (tx) => {
          const existing = await this.findTenant(tx, id);
          if (!existing) throw new NotFoundException('租户不存在');
          const updated = await tx.tenant.update({
            where: { id },
            data: {
              isEnabled: false,
              status: 'DISABLED',
              deletedAt: new Date(),
            },
          });
          await this.appendPlatformAudit(tx, {
            semanticAction: 'UPDATE_TENANT_STATUS',
            targetId: id,
            targetType: 'Tenant',
            beforeValue: this.tenantAuditState(existing),
            afterValue: this.tenantAuditState(updated),
          });
        });
      },
    );
    return { id };
  }

  async changeOwner(id: number, ownerUserId: number) {
    const tenant = await this.prisma.runWithTenantBypass(
      this.bypassMetadata(
        'changeOwner',
        'Change the owner of a platform-managed tenant',
        ['Tenant', 'User', 'Role'],
      ),
      (client) => client.$transaction(async (tx) => {
        const existing = await this.findTenant(tx, id);
        if (!existing) throw new NotFoundException('租户不存在');
        const owner = await tx.user.findFirst({
          where: {
            id: ownerUserId,
            tenantId: id,
            deletedAt: null,
            isEnabled: true,
            roles: { some: { tenantId: id, code: 'admin', deletedAt: null } },
          },
          select: { id: true },
        });
        if (!owner) {
          throw new NotFoundException('新的租户所有者必须是当前租户的启用管理员');
        }
        const updated = await tx.tenant.update({
          where: { id },
          data: { ownerUserId },
          include: { subscription: { include: { plan: true } } },
        });
        await this.appendPlatformAudit(tx, {
          semanticAction: 'CHANGE_TENANT_OWNER',
          targetId: id,
          targetType: 'Tenant',
          beforeValue: { id, ownerUserId: existing.ownerUserId },
          afterValue: { id, ownerUserId },
        });
        return updated;
      }),
    );
    return toTenantVo(tenant);
  }

  private async ensureTenantExists(client: PlatformTenantBypassTransactionClient, id: number) {
    const tenant = await client.tenant.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });
    if (!tenant) {
      throw new NotFoundException('租户不存在');
    }
  }

  private findTenant(client: PlatformTenantBypassTransactionClient, id: number) {
    return client.tenant.findFirst({
      where: { id, deletedAt: null },
      include: { subscription: { include: { plan: true } } },
    });
  }

  private bypassMetadata(method: string, reason: string, affectedModels: string[]) {
    return { caller: `SaasTenantsService.${method}`, reason, affectedModels };
  }

  private appendPlatformAudit(
    tx: PlatformAuditedTenantBypassTransactionClient,
    input: {
      semanticAction: string;
      targetId: number;
      targetType: string;
      beforeValue: unknown;
      afterValue: unknown;
    },
  ) {
    const event = this.auditEvents.create({
      actorDomain: 'PLATFORM',
      tenantId: undefined,
      success: true,
      params: { id: input.targetId },
      beforeValue: input.beforeValue,
      afterValue: input.afterValue,
    }, {
      module: 'saas-tenants',
      action: LogAction.UPDATE,
      semanticAction: input.semanticAction,
      targetType: input.targetType,
      targetId: 'params.id',
      captureDiff: true,
      critical: true,
    });
    return this.auditOutbox.append(tx, event);
  }

  private tenantAuditState(tenant: any) {
    return {
      id: tenant.id,
      name: tenant.name,
      status: tenant.status,
      isEnabled: tenant.isEnabled,
      ownerUserId: tenant.ownerUserId,
      deleted: Boolean(tenant.deletedAt),
    };
  }

  private expandMenuIdsWithAncestors(
    menuIds: number[],
    menuById: Map<number, SystemMenuCatalogItem>,
  ) {
    const result = new Set<number>();

    for (const menuId of menuIds) {
      let current = menuById.get(menuId);
      while (current) {
        result.add(current.id);
        current = current.parentId ? menuById.get(current.parentId) : undefined;
      }
    }

    return Array.from(result).sort((a, b) => a - b);
  }

  private async getTenantPlanMenuIds(tenantId: number) {
    return this.prisma.runWithTenantBypass(
      this.bypassMetadata('getTenantPlanMenuIds', 'Read tenant subscription menu ceiling', [
        'Tenant',
        'TenantSubscription',
        'SaasPlanMenuGrant',
      ]),
      async (client) => {
        await this.ensureTenantExists(client, tenantId);
        const subscription = await client.tenantSubscription.findFirst({
          where: { tenantId, deletedAt: null },
          include: { plan: { include: { menuGrants: { select: { systemMenuId: true } } } } },
        });
        if (!subscription) {
          throw new BadRequestException('租户当前没有有效的套餐订阅');
        }
        return new Set(subscription.plan.menuGrants.map((grant) => grant.systemMenuId));
      },
    );
  }

  private buildMenuTree<T extends { id: number; parentId: number | null }>(menus: T[]) {
    const menuMap = new Map<number, T & { children?: T[] }>();
    const roots: Array<T & { children?: T[] }> = [];

    for (const menu of menus) {
      menuMap.set(menu.id, { ...menu, children: [] });
    }

    for (const menu of menus) {
      const node = menuMap.get(menu.id);
      if (!node) continue;
      if (menu.parentId) {
        const parent = menuMap.get(menu.parentId);
        if (parent) {
          parent.children?.push(node);
          continue;
        }
      }
      roots.push(node);
    }

    const cleanMenu = (menu: T & { children?: T[] }) => {
      if (!menu.children?.length) {
        delete menu.children;
        return;
      }
      menu.children.forEach((child) => cleanMenu(child as T & { children?: T[] }));
    };
    roots.forEach(cleanMenu);

    return roots;
  }
}
