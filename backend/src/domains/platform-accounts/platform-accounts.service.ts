import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';
import type { PlatformTransactionClient } from '@/infrastructure/prisma/platform-prisma.service';
import { RedisService } from '@/infrastructure/redis/redis.service';
import { AuditEventFactory } from '@/common/observability/audit/audit-event.factory';
import { AuditOutboxService } from '@/common/observability/audit/audit-outbox.service';
import { LogAction } from '@prisma/client';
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
    private readonly auditOutbox: AuditOutboxService,
    private readonly auditEvents: AuditEventFactory,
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
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const account = await this.prisma.runInTransaction(async (tx) => {
      await this.assertUnique(username, email, undefined, tx);
      const created = await tx.platformUser.create({
        data: {
          username,
          password: passwordHash,
          name: dto.name?.trim() || null,
          email,
          isEnabled: dto.isEnabled ?? true,
          isSuperAdmin: dto.isSuperAdmin ?? false,
          permissions: this.normalizePermissions(dto.permissions),
        },
      });
      await this.appendPlatformAudit(tx, actor, {
        semanticAction: 'CREATE_PLATFORM_ACCOUNT',
        targetId: created.id,
        beforeValue: undefined,
        afterValue: this.toSafeAccount(created as PlatformAccountEntity),
      });
      return created;
    });
    return this.toSafeAccount(account);
  }

  async update(id: number, actor: PlatformActor, dto: UpdatePlatformAccountDto) {
    const account = await this.prisma.runInTransaction(async (tx) => {
      const existing = await this.findActive(id, tx);
      this.assertCanManageTarget(actor, existing);
      if (id === actor.userId && dto.isEnabled === false) {
        throw new ForbiddenException('不能停用当前登录账号');
      }
      this.assertPrivilegeAssignment(
        actor,
        dto.isSuperAdmin ?? existing.isSuperAdmin,
        dto.permissions ?? this.normalizePermissions(existing.permissions),
      );
      await this.assertLastSuperAdmin(existing, dto, tx);

      const email = dto.email === undefined ? undefined : dto.email?.trim() || null;
      if (email !== undefined && email !== existing.email) {
        await this.assertUnique(undefined, email, id, tx);
      }

      const updated = await tx.platformUser.update({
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
      const privilegeUpdate = dto.isEnabled !== undefined ||
        dto.isSuperAdmin !== undefined || dto.permissions !== undefined;
      await this.appendPlatformAudit(tx, actor, {
        semanticAction: privilegeUpdate
          ? 'UPDATE_PLATFORM_ACCOUNT_PRIVILEGES'
          : 'UPDATE_PLATFORM_ACCOUNT',
        targetId: id,
        beforeValue: this.toSafeAccount(existing),
        afterValue: this.toSafeAccount(updated as PlatformAccountEntity),
      });
      return updated;
    });

    if (dto.isEnabled === false || dto.isSuperAdmin !== undefined || dto.permissions !== undefined) {
      await this.redis.deletePlatformUserTokens(id);
    }
    return this.toSafeAccount(account);
  }

  async resetPassword(id: number, password: string, actor: PlatformActor) {
    const passwordHash = await bcrypt.hash(password, 10);
    const account = await this.prisma.runInTransaction(async (tx) => {
      const existing = await this.findActive(id, tx);
      this.assertCanManageTarget(actor, existing);
      const updated = await tx.platformUser.update({
        where: { id },
        data: { password: passwordHash },
      });
      await this.appendPlatformAudit(tx, actor, {
        semanticAction: 'RESET_PLATFORM_PASSWORD',
        targetId: id,
        beforeValue: { id, passwordState: 'SET' },
        afterValue: { id, passwordState: 'RESET' },
      });
      return updated;
    });
    await this.redis.deletePlatformUserTokens(id);
    return this.toSafeAccount(account);
  }

  async remove(id: number, actor: PlatformActor) {
    await this.prisma.runInTransaction(async (tx) => {
      const existing = await this.findActive(id, tx);
      this.assertCanManageTarget(actor, existing);
      if (id === actor.userId) {
        throw new ForbiddenException('不能删除当前登录账号');
      }
      await this.assertLastSuperAdmin(existing, { isEnabled: false }, tx);
      const updated = await tx.platformUser.update({
        where: { id },
        data: { isEnabled: false, deletedAt: new Date() },
      });
      await this.appendPlatformAudit(tx, actor, {
        semanticAction: 'DELETE_PLATFORM_ACCOUNT',
        targetId: id,
        beforeValue: this.toSafeAccount(existing),
        afterValue: this.toSafeAccount(updated as PlatformAccountEntity),
      });
    });
    await this.redis.deletePlatformUserTokens(id);
    return { id };
  }

  private async findActive(
    id: number,
    client: Pick<PlatformTransactionClient, 'platformUser'> | PlatformPrismaService = this.prisma,
  ): Promise<PlatformAccountEntity> {
    const account = await client.platformUser.findFirst({
      where: { id, deletedAt: null },
    });
    if (!account) throw new NotFoundException('平台账号不存在');
    return account as PlatformAccountEntity;
  }

  private async assertUnique(
    username?: string,
    email?: string | null,
    excludeId?: number,
    client: Pick<PlatformTransactionClient, 'platformUser'> | PlatformPrismaService = this.prisma,
  ) {
    const conditions: Array<Record<string, unknown>> = [];
    if (username) conditions.push({ username });
    if (email) conditions.push({ email });
    if (!conditions.length) return;

    const duplicate = await client.platformUser.findFirst({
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
    client: Pick<PlatformTransactionClient, 'platformUser'> | PlatformPrismaService = this.prisma,
  ) {
    const removesEnabledSuperAdmin = existing.isEnabled && existing.isSuperAdmin &&
      (dto.isEnabled === false || dto.isSuperAdmin === false);
    if (!removesEnabledSuperAdmin) return;

    const remaining = await client.platformUser.count({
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

  private appendPlatformAudit(
    tx: PlatformTransactionClient,
    actor: PlatformActor,
    input: {
      semanticAction: string;
      targetId: number;
      beforeValue: unknown;
      afterValue: unknown;
    },
  ) {
    const event = this.auditEvents.create({
      actorDomain: 'PLATFORM',
      actorId: actor.userId,
      success: true,
      params: { id: input.targetId },
      beforeValue: input.beforeValue,
      afterValue: input.afterValue,
    }, {
      module: 'platform-accounts',
      action: input.semanticAction.startsWith('DELETE') ? LogAction.DELETE :
        input.semanticAction.startsWith('CREATE') ? LogAction.CREATE : LogAction.UPDATE,
      semanticAction: input.semanticAction,
      targetType: 'PlatformUser',
      targetId: 'params.id',
      captureDiff: true,
      critical: true,
      excludePaths: ['password'],
    });
    return this.auditOutbox.append(tx, event);
  }
}
