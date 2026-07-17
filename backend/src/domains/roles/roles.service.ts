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

@Injectable()
export class RolesService {
  constructor(private readonly prisma: TenantPrismaService) {}

  async create(createRoleDto: CreateRoleDto) {
    const existingRole = await this.prisma.role.findFirst({
      where: { code: createRoleDto.code, deletedAt: null },
    });
    if (existingRole) throw new ConflictException('角色编码已存在');

    const { menuIds, ...roleData } = createRoleDto;
    if (menuIds) await this.ensureTenantMenus(menuIds);
    const role = await this.prisma.role.create({
      data: this.prisma.withTenantData(roleData),
    });
    if (menuIds) await this.replaceRoleMenuGrants(role.id, menuIds);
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
    const existingRole = await this.prisma.role.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existingRole) throw new NotFoundException('角色不存在');

    if (updateRoleDto.code && updateRoleDto.code !== existingRole.code) {
      const duplicateRole = await this.prisma.role.findFirst({
        where: { code: updateRoleDto.code, deletedAt: null, NOT: { id } },
      });
      if (duplicateRole) throw new ConflictException('角色编码已存在');
    }

    const { menuIds, ...roleData } = updateRoleDto;
    if (menuIds) await this.ensureTenantMenus(menuIds);
    const role = await this.prisma.role.update({ where: { id }, data: roleData });
    if (menuIds) await this.replaceRoleMenuGrants(id, menuIds);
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
    const role = await this.prisma.role.findFirst({ where: { id: roleId, deletedAt: null } });
    if (!role) throw new NotFoundException('角色不存在');
    await this.ensureTenantMenus(menuIds);
    await this.replaceRoleMenuGrants(roleId, menuIds);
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

  private async replaceRoleMenuGrants(roleId: number, menuIds: number[]) {
    await this.prisma.replaceRoleMenuGrants(roleId, menuIds);
  }

  private async ensureTenantMenus(menuIds: number[]) {
    const uniqueIds = Array.from(new Set(menuIds));
    if (uniqueIds.length === 0) return;
    const grantedCount = await this.prisma.tenantMenuGrant.count({
      where: {
        systemMenuId: { in: uniqueIds },
        systemMenu: { is: { deletedAt: null, isEnabled: true } },
      },
    });
    if (grantedCount !== uniqueIds.length) {
      throw new ForbiddenException('不能分配租户未开通的功能权限');
    }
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
