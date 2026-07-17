import { Injectable, NotFoundException } from '@nestjs/common';
import {
  PlatformPrismaService,
  type PlatformTenantBypassTransactionClient,
} from '@/infrastructure/prisma/platform-prisma.service';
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
    const menus = await this.prisma.systemMenu.findMany({
      where: { deletedAt: null, isEnabled: true },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });
    const grants = await this.prisma.runWithTenantBypass(
      this.bypassMetadata('findMenus', 'Read a tenant menu grant catalog', [
        'Tenant',
        'TenantMenuGrant',
      ]),
      async (client) => {
        await this.ensureTenantExists(client, id);
        return client.tenantMenuGrant.findMany({
          where: { tenantId: id },
          select: { systemMenuId: true },
        });
      },
    );
    const grantedIds = new Set(grants.map((grant) => grant.systemMenuId));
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
    const grantedMenuIds = this.expandMenuIdsWithAncestors(uniqueIds, menuById);

    await this.prisma.runWithTenantBypass(
      this.bypassMetadata(
        'updateMenuGrants',
        'Update a tenant menu grant ceiling and detach revoked role menus',
        ['Tenant', 'TenantMenuGrant', 'RoleMenuGrant'],
      ),
      async (client) => {
        await this.ensureTenantExists(client, id);
        return client.$transaction(async (tx) => {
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
        const existing = await this.findTenant(client, id);
        if (!existing) throw new NotFoundException('租户不存在');
        return client.tenant.update({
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
      },
    );
    return toTenantVo(tenant);
  }

  async remove(id: number) {
    await this.prisma.runWithTenantBypass(
      this.bypassMetadata('remove', 'Soft-delete a platform-managed tenant', ['Tenant']),
      async (client) => {
        const existing = await this.findTenant(client, id);
        if (!existing) throw new NotFoundException('租户不存在');
        await client.tenant.update({
          where: { id },
          data: {
            isEnabled: false,
            status: 'DISABLED',
            deletedAt: new Date(),
          },
        });
      },
    );
    return { id };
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
