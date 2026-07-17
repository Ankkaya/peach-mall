import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { CreateMenuDto } from './dto/create-menu.dto';
import { UpdateMenuDto } from './dto/update-menu.dto';
import { MenuVo } from '@/menus/vo';
import { IconAssetsService } from '@/infrastructure/icon-assets/icon-assets.service';

@Injectable()
export class MenusService {
  constructor(
    private readonly prisma: TenantPrismaService,
    private readonly iconAssetsService: IconAssetsService,
  ) {}

  create(_createMenuDto: CreateMenuDto) {
    throw new ForbiddenException('系统菜单由平台统一维护，租户不能创建菜单定义');
  }

  async findAll() {
    const menus = await this.loadGrantedMenus();
    const treeMenus = this.buildTree(menus);
    return Promise.all(treeMenus.map((menu) => this.toMenuVo(menu)));
  }

  async findAllFlat() {
    const menus = await this.loadGrantedMenus();
    return Promise.all(menus.map((menu) => this.toMenuVo(menu)));
  }

  async findOne(id: number) {
    const grant = await this.prisma.tenantMenuGrant.findFirst({
      where: {
        systemMenuId: id,
        systemMenu: { is: { deletedAt: null, isEnabled: true } },
      },
      include: { systemMenu: true },
    });

    if (!grant) {
      throw new NotFoundException('菜单不存在或当前租户未开通');
    }

    return this.toMenuVo(this.toGrantedMenu(grant.systemMenu));
  }

  update(_id: number, _updateMenuDto: UpdateMenuDto) {
    throw new ForbiddenException('系统菜单由平台统一维护，租户不能修改菜单定义');
  }

  remove(_id: number) {
    throw new ForbiddenException('系统菜单由平台统一维护，租户不能删除菜单定义');
  }

  removeMany(_ids: number[]) {
    throw new ForbiddenException('系统菜单由平台统一维护，租户不能删除菜单定义');
  }

  async findMenusByRoleId(roleId: number) {
    const role = await this.prisma.role.findFirst({
      where: { id: roleId, deletedAt: null },
      select: { id: true, code: true },
    });
    if (!role) {
      throw new NotFoundException('角色不存在');
    }

    const menus = role.code === 'admin'
      ? await this.loadGrantedMenus()
      : await this.loadRoleGrantedMenus([role.id]);
    return this.buildTree(menus);
  }

  async findMenusByUserId(userId: number) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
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

    const menus = user.roles.some((role) => role.code === 'admin')
      ? await this.loadGrantedMenus()
      : await this.loadRoleGrantedMenus(user.roles.map((role) => role.id));
    const treeMenus = this.buildTree(menus);
    return Promise.all(treeMenus.map((menu) => this.toMenuVo(menu)));
  }

  private async loadGrantedMenus() {
    const grants = await this.prisma.tenantMenuGrant.findMany({
      where: { systemMenu: { is: { deletedAt: null, isEnabled: true } } },
      include: { systemMenu: true },
      orderBy: { systemMenu: { order: 'asc' } },
    });
    return grants.map((grant) => this.toGrantedMenu(grant.systemMenu));
  }

  private async loadRoleGrantedMenus(roleIds: number[]) {
    if (roleIds.length === 0) return [];

    const grants = await this.prisma.roleMenuGrant.findMany({
      where: {
        roleId: { in: roleIds },
        systemMenu: { is: { deletedAt: null, isEnabled: true } },
      },
      include: { systemMenu: true },
      orderBy: { systemMenu: { order: 'asc' } },
    });
    const unique = new Map<number, any>();
    for (const grant of grants) {
      unique.set(grant.systemMenuId, this.toGrantedMenu(grant.systemMenu));
    }
    return [...unique.values()];
  }

  private toGrantedMenu(systemMenu: any) {
    return { ...systemMenu, isTenantGranted: true };
  }

  private buildTree(menus: any[]): any[] {
    const menuMap = new Map<number, any>();
    const roots: any[] = [];
    menus.forEach((menu) => menuMap.set(menu.id, { ...menu, children: [] }));
    menus.forEach((menu) => {
      const menuNode = menuMap.get(menu.id);
      const parent = menu.parentId ? menuMap.get(menu.parentId) : undefined;
      if (parent) parent.children.push(menuNode);
      else roots.push(menuNode);
    });
    return roots;
  }

  private async toMenuVo(entity: any): Promise<MenuVo> {
    const children = entity.children?.length
      ? await Promise.all(entity.children.map((child: any) => this.toMenuVo(child)))
      : undefined;
    return MenuVo.fromEntity({
      ...entity,
      iconUrl: await this.iconAssetsService.resolveIconUrl(entity.icon),
      children,
    });
  }
}
