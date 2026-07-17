import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';
import { IconAssetsService } from '@/infrastructure/icon-assets/icon-assets.service';
import { CreateMenuDto } from '@/domains/menus/dto/create-menu.dto';
import { UpdateMenuDto } from '@/domains/menus/dto/update-menu.dto';
import { MenuVo } from '@/menus/vo';

@Injectable()
export class SaasMenusService {
  constructor(
    private readonly prisma: PlatformPrismaService,
    private readonly iconAssetsService: IconAssetsService,
  ) {}

  async findAll(format?: string) {
    const menus = await this.prisma.systemMenu.findMany({
      where: { deletedAt: null },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });
    const result = format === 'flat' ? menus : this.buildTree(menus);
    return Promise.all(result.map((menu) => this.toMenuVo(menu)));
  }

  async findOne(id: number) {
    const menu = await this.prisma.systemMenu.findFirst({
      where: { id, deletedAt: null },
    });
    if (!menu) throw new NotFoundException('菜单不存在');
    return this.toMenuVo(menu);
  }

  async create(dto: CreateMenuDto) {
    await this.ensureParent(dto.parentId);
    const menu = await this.prisma.systemMenu.create({
      data: { ...this.normalizeMenuData(dto), code: dto.code.trim(), name: dto.name.trim() },
    });
    return this.toMenuVo(menu);
  }

  async update(id: number, dto: UpdateMenuDto) {
    const existing = await this.prisma.systemMenu.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('菜单不存在');
    if (dto.parentId === id) throw new BadRequestException('父级菜单不能是自己');
    if (dto.code !== undefined && dto.code.trim() !== existing.code) {
      throw new BadRequestException('系统菜单稳定编码创建后不能修改');
    }
    await this.ensureParent(dto.parentId);
    const menu = await this.prisma.systemMenu.update({
      where: { id },
      data: this.normalizeMenuData(dto),
    });
    return this.toMenuVo(menu);
  }

  async remove(id: number) {
    const menu = await this.findExisting(id);
    const childCount = await this.prisma.systemMenu.count({
      where: { parentId: id, deletedAt: null },
    });
    if (childCount > 0) throw new BadRequestException('不能删除有子菜单的菜单');
    await this.prisma.systemMenu.update({ where: { id }, data: { deletedAt: new Date() } });
    return menu;
  }

  async removeMany(ids: number[]) {
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.length === 0) return { count: 0, ids: [] };
    const count = await this.prisma.systemMenu.count({
      where: { id: { in: uniqueIds }, deletedAt: null },
    });
    if (count !== uniqueIds.length) throw new NotFoundException('部分菜单不存在或已删除');
    const childCount = await this.prisma.systemMenu.count({
      where: { parentId: { in: uniqueIds }, id: { notIn: uniqueIds }, deletedAt: null },
    });
    if (childCount > 0) throw new BadRequestException('不能删除存在子菜单的菜单');
    const result = await this.prisma.systemMenu.updateMany({
      where: { id: { in: uniqueIds }, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    return { count: result.count, ids: uniqueIds };
  }

  private normalizeMenuData(dto: CreateMenuDto | UpdateMenuDto) {
    return {
      ...(dto.code !== undefined ? { code: dto.code.trim() } : {}),
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.path !== undefined ? { path: dto.path?.trim() || null } : {}),
      ...(dto.icon !== undefined ? { icon: dto.icon?.trim() || null } : {}),
      ...(dto.component !== undefined ? { component: dto.component?.trim() || null } : {}),
      ...(dto.redirect !== undefined ? { redirect: dto.redirect?.trim() || null } : {}),
      ...(dto.permission !== undefined ? { permission: dto.permission?.trim() || null } : {}),
      ...(dto.parentId !== undefined ? { parentId: dto.parentId ?? null } : {}),
      ...(dto.order !== undefined ? { order: dto.order } : {}),
      ...(dto.hidden !== undefined ? { hidden: dto.hidden } : {}),
      ...(dto.type !== undefined ? { type: dto.type } : {}),
      ...(dto.isEnabled !== undefined ? { isEnabled: dto.isEnabled } : {}),
      ...(dto.defaultGranted !== undefined ? { defaultGranted: dto.defaultGranted } : {}),
    };
  }

  private async findExisting(id: number) {
    const menu = await this.prisma.systemMenu.findFirst({ where: { id, deletedAt: null } });
    if (!menu) throw new NotFoundException('菜单不存在');
    return menu;
  }

  private async ensureParent(parentId?: number | null) {
    if (!parentId) return;
    const parent = await this.prisma.systemMenu.findFirst({
      where: { id: parentId, deletedAt: null },
    });
    if (!parent) throw new NotFoundException('父级菜单不存在');
  }

  private buildTree<T extends { id: number; parentId: number | null }>(menus: T[]) {
    const map = new Map<number, T & { children?: T[] }>();
    const roots: Array<T & { children?: T[] }> = [];
    menus.forEach((menu) => map.set(menu.id, { ...menu, children: [] }));
    menus.forEach((menu) => {
      const node = map.get(menu.id)!;
      const parent = menu.parentId ? map.get(menu.parentId) : undefined;
      if (parent) parent.children?.push(node);
      else roots.push(node);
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
