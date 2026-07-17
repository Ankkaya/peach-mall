import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';
import { RedisService } from '@/infrastructure/redis/redis.service';
import { CreatePlatformAccountDto } from './dto/create-platform-account.dto';
import { UpdatePlatformAccountDto } from './dto/update-platform-account.dto';
import * as bcrypt from 'bcrypt';

type PlatformAccountEntity = {
  id: number;
  username: string;
  password: string;
  name: string | null;
  email: string | null;
  isEnabled: boolean;
  isSuperAdmin: boolean;
  permissions: unknown;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
};

type PlatformActor = {
  userId: number;
  isSuperAdmin: boolean;
  permissions: string[];
};

@Injectable()
export class PlatformAccountsService {
  constructor(
    private readonly prisma: PlatformPrismaService,
    private readonly redis: RedisService,
  ) {}

  async findAll() {
    const accounts = await this.prisma.platformUser.findMany({
      where: { deletedAt: null },
      orderBy: [{ isSuperAdmin: 'desc' }, { createdAt: 'asc' }],
    });
    return accounts.map((account) => this.toSafeAccount(account));
  }

  async create(dto: CreatePlatformAccountDto, actor: PlatformActor) {
    const username = dto.username.trim();
    const email = dto.email?.trim() || null;
    this.assertPrivilegeAssignment(actor, dto.isSuperAdmin ?? false, dto.permissions ?? []);
    await this.assertUnique(username, email);

    const account = await this.prisma.platformUser.create({
      data: {
        username,
        password: await bcrypt.hash(dto.password, 10),
        name: dto.name?.trim() || null,
        email,
        isEnabled: dto.isEnabled ?? true,
        isSuperAdmin: dto.isSuperAdmin ?? false,
        permissions: this.normalizePermissions(dto.permissions),
      },
    });
    return this.toSafeAccount(account);
  }

  async update(id: number, actor: PlatformActor, dto: UpdatePlatformAccountDto) {
    const existing = await this.findActive(id);
    this.assertCanManageTarget(actor, existing);
    if (id === actor.userId && dto.isEnabled === false) {
      throw new ForbiddenException('不能停用当前登录账号');
    }
    this.assertPrivilegeAssignment(
      actor,
      dto.isSuperAdmin ?? existing.isSuperAdmin,
      dto.permissions ?? this.normalizePermissions(existing.permissions),
    );
    await this.assertLastSuperAdmin(existing, dto);

    const email = dto.email === undefined ? undefined : dto.email?.trim() || null;
    if (email !== undefined && email !== existing.email) {
      await this.assertUnique(undefined, email, id);
    }

    const account = await this.prisma.platformUser.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name?.trim() || null } : {}),
        ...(email !== undefined ? { email } : {}),
        ...(dto.isEnabled !== undefined ? { isEnabled: dto.isEnabled } : {}),
        ...(dto.isSuperAdmin !== undefined ? { isSuperAdmin: dto.isSuperAdmin } : {}),
        ...(dto.permissions !== undefined
          ? { permissions: this.normalizePermissions(dto.permissions) }
          : {}),
      },
    });

    if (dto.isEnabled === false || dto.isSuperAdmin !== undefined || dto.permissions !== undefined) {
      await this.redis.deletePlatformUserTokens(id);
    }
    return this.toSafeAccount(account);
  }

  async resetPassword(id: number, password: string, actor: PlatformActor) {
    const existing = await this.findActive(id);
    this.assertCanManageTarget(actor, existing);
    const account = await this.prisma.platformUser.update({
      where: { id },
      data: { password: await bcrypt.hash(password, 10) },
    });
    await this.redis.deletePlatformUserTokens(id);
    return this.toSafeAccount(account);
  }

  async remove(id: number, actor: PlatformActor) {
    const existing = await this.findActive(id);
    this.assertCanManageTarget(actor, existing);
    if (id === actor.userId) {
      throw new ForbiddenException('不能删除当前登录账号');
    }
    await this.assertLastSuperAdmin(existing, { isEnabled: false });

    await this.prisma.platformUser.update({
      where: { id },
      data: { isEnabled: false, deletedAt: new Date() },
    });
    await this.redis.deletePlatformUserTokens(id);
    return { id };
  }

  private async findActive(id: number): Promise<PlatformAccountEntity> {
    const account = await this.prisma.platformUser.findFirst({
      where: { id, deletedAt: null },
    });
    if (!account) throw new NotFoundException('平台账号不存在');
    return account as PlatformAccountEntity;
  }

  private async assertUnique(username?: string, email?: string | null, excludeId?: number) {
    const conditions: Array<Record<string, unknown>> = [];
    if (username) conditions.push({ username });
    if (email) conditions.push({ email });
    if (!conditions.length) return;

    const duplicate = await this.prisma.platformUser.findFirst({
      where: {
        OR: conditions,
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
      select: { username: true, email: true },
    });
    if (!duplicate) return;
    if (username && duplicate.username === username) {
      throw new ConflictException('平台用户名已存在');
    }
    throw new ConflictException('平台邮箱已被使用');
  }

  private async assertLastSuperAdmin(
    existing: PlatformAccountEntity,
    dto: Pick<UpdatePlatformAccountDto, 'isEnabled' | 'isSuperAdmin'>,
  ) {
    const removesEnabledSuperAdmin = existing.isEnabled && existing.isSuperAdmin &&
      (dto.isEnabled === false || dto.isSuperAdmin === false);
    if (!removesEnabledSuperAdmin) return;

    const remaining = await this.prisma.platformUser.count({
      where: {
        id: { not: existing.id },
        isEnabled: true,
        isSuperAdmin: true,
        deletedAt: null,
      },
    });
    if (remaining === 0) {
      throw new ConflictException('不能停用或降级最后一个平台超级管理员');
    }
  }

  private normalizePermissions(value?: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return Array.from(
      new Set(
        value
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    ).sort();
  }

  private assertCanManageTarget(actor: PlatformActor, target: PlatformAccountEntity) {
    if (target.isSuperAdmin && !actor.isSuperAdmin) {
      throw new ForbiddenException('只有超级管理员可以管理超级管理员账号');
    }
  }

  private assertPrivilegeAssignment(
    actor: PlatformActor,
    isSuperAdmin: boolean,
    permissions: string[],
  ) {
    if (actor.isSuperAdmin) return;
    if (isSuperAdmin || permissions.includes('platform:*')) {
      throw new ForbiddenException('只有超级管理员可以授予超级管理员权限');
    }
    const actorPermissions = new Set(actor.permissions ?? []);
    if (permissions.some((permission) => !actorPermissions.has(permission))) {
      throw new ForbiddenException('不能授予当前账号不具备的平台权限');
    }
  }

  private toSafeAccount(account: PlatformAccountEntity) {
    return {
      id: account.id,
      username: account.username,
      name: account.name,
      email: account.email,
      isEnabled: account.isEnabled,
      isSuperAdmin: account.isSuperAdmin,
      permissions: Array.isArray(account.permissions)
        ? account.permissions.filter((item): item is string => typeof item === 'string')
        : [],
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
    };
  }
}
