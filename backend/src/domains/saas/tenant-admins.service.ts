import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  PlatformPrismaService,
  type PlatformAuditedTenantBypassTransactionClient,
  type PlatformTenantBypassTransactionClient,
} from '@/infrastructure/prisma/platform-prisma.service';
import { RedisService } from '@/infrastructure/redis/redis.service';
import { AuditEventFactory } from '@/common/observability/audit/audit-event.factory';
import { AuditOutboxService } from '@/common/observability/audit/audit-outbox.service';
import { LogAction } from '@prisma/client';
import { CreateTenantAdminDto } from './dto/create-tenant-admin.dto';
import { UpdateTenantAdminDto } from './dto/update-tenant-admin.dto';
import * as bcrypt from 'bcrypt';

@Injectable()
export class TenantAdminsService {
  constructor(
    private readonly prisma: PlatformPrismaService,
    private readonly redis: RedisService,
    private readonly auditOutbox: AuditOutboxService,
    private readonly auditEvents: AuditEventFactory,
  ) {}

  async findAll(tenantId: number) {
    const admins = await this.prisma.runWithTenantBypass(
      this.metadata('findAll', 'List administrator accounts for a tenant', tenantId),
      async (client) => {
        await this.ensureTenant(client, tenantId);
        return client.user.findMany({
          where: {
            tenantId,
            deletedAt: null,
            roles: { some: { tenantId, code: 'admin', deletedAt: null } },
          },
          orderBy: { createdAt: 'asc' },
        });
      },
    );
    return admins.map((admin) => this.toAdminVo(admin));
  }

  async create(tenantId: number, dto: CreateTenantAdminDto) {
    const userLimit = await this.getUserLimit(tenantId);
    const admin = await this.prisma.runWithTenantBypass(
      this.metadata('create', 'Create an administrator account for a tenant', tenantId),
      (client) => client.$transaction(async (tx) => {
        await this.ensureTenant(tx, tenantId);
        if (userLimit !== null) {
          const activeUsers = await tx.user.count({ where: { tenantId, deletedAt: null } });
          if (activeUsers >= userLimit) {
            throw new ConflictException(`租户用户数已达到套餐上限（${userLimit}）`);
          }
        }

        const username = dto.username.trim();
        const email = dto.email?.trim() || null;
        await this.assertUnique(tx, tenantId, username, email);
        const adminRole = await tx.role.findFirst({
          where: { tenantId, code: 'admin', deletedAt: null },
          select: { id: true },
        });
        if (!adminRole) throw new ConflictException('租户管理员角色不存在');

        const created = await tx.user.create({
          data: {
            tenantId,
            username,
            password: await bcrypt.hash(dto.password, 10),
            name: dto.name?.trim() || null,
            email,
            isEnabled: true,
            roles: { connect: [{ id: adminRole.id }] },
          },
        });
        await this.appendBypassAudit(tx, tenantId, created.id, 'CREATE_TENANT_ADMIN',
          undefined, this.adminAuditState(created));
        return created;
      }),
    );
    return this.toAdminVo(admin);
  }

  async update(tenantId: number, userId: number, dto: UpdateTenantAdminDto) {
    const admin = await this.prisma.runWithTenantBypass(
      this.metadata('update', 'Update an administrator account for a tenant', tenantId),
      (client) => client.$transaction(async (tx) => {
        await this.ensureTenant(tx, tenantId);
        const existing = await this.findAdmin(tx, tenantId, userId);
        if (dto.isEnabled === false && existing.isEnabled) {
          const enabledAdmins = await tx.user.count({
            where: {
              tenantId,
              id: { not: userId },
              deletedAt: null,
              isEnabled: true,
              roles: { some: { tenantId, code: 'admin', deletedAt: null } },
            },
          });
          if (enabledAdmins === 0) {
            throw new ConflictException('不能停用最后一个租户管理员');
          }
        }

        const email = dto.email === undefined ? undefined : dto.email?.trim() || null;
        if (email !== undefined && email !== existing.email) {
          await this.assertUnique(tx, tenantId, undefined, email, userId);
        }
        const updated = await tx.user.update({
          where: { id: userId },
          data: {
            ...(dto.name !== undefined ? { name: dto.name?.trim() || null } : {}),
            ...(email !== undefined ? { email } : {}),
            ...(dto.isEnabled !== undefined ? { isEnabled: dto.isEnabled } : {}),
          },
        });
        await this.appendBypassAudit(tx, tenantId, userId, 'UPDATE_TENANT_ADMIN',
          this.adminAuditState(existing), this.adminAuditState(updated));
        return updated;
      }),
    );

    if (dto.isEnabled === false) {
      await this.redis.deleteUserTokens(tenantId, userId);
    }
    return this.toAdminVo(admin);
  }

  async resetPassword(tenantId: number, userId: number, password: string) {
    const admin = await this.prisma.runWithTenantBypass(
      this.metadata('resetPassword', 'Reset an administrator password for a tenant', tenantId),
      (client) => client.$transaction(async (tx) => {
        await this.ensureTenant(tx, tenantId);
        await this.findAdmin(tx, tenantId, userId);
        const updated = await tx.user.update({
          where: { id: userId },
          data: { password: await bcrypt.hash(password, 10) },
        });
        await this.appendBypassAudit(
          tx,
          tenantId,
          userId,
          'RESET_TENANT_ADMIN_PASSWORD',
          { id: userId, tenantId, passwordState: 'SET' },
          { id: userId, tenantId, passwordState: 'RESET' },
        );
        return updated;
      }),
    );
    await this.redis.deleteUserTokens(tenantId, userId);
    return this.toAdminVo(admin);
  }

  private async ensureTenant(client: PlatformTenantBypassTransactionClient, tenantId: number) {
    const tenant = await client.tenant.findFirst({
      where: { id: tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!tenant) throw new NotFoundException('租户不存在');
  }

  private async findAdmin(
    client: PlatformTenantBypassTransactionClient,
    tenantId: number,
    userId: number,
  ) {
    const admin = await client.user.findFirst({
      where: {
        id: userId,
        tenantId,
        deletedAt: null,
        roles: { some: { tenantId, code: 'admin', deletedAt: null } },
      },
    });
    if (!admin) throw new NotFoundException('租户管理员账号不存在');
    return admin;
  }

  private async assertUnique(
    client: PlatformTenantBypassTransactionClient,
    tenantId: number,
    username?: string,
    email?: string | null,
    excludeId?: number,
  ) {
    const conditions: Array<Record<string, unknown>> = [];
    if (username) conditions.push({ username });
    if (email) conditions.push({ email });
    if (!conditions.length) return;
    const duplicate = await client.user.findFirst({
      where: {
        tenantId,
        OR: conditions,
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
      select: { username: true, email: true },
    });
    if (!duplicate) return;
    if (username && duplicate.username === username) throw new ConflictException('租户用户名已存在');
    throw new ConflictException('租户邮箱已被使用');
  }

  private async getUserLimit(tenantId: number): Promise<number | null> {
    const subscription = await this.prisma.tenantSubscription.findFirst({
      where: { tenantId, deletedAt: null },
      include: { plan: { select: { userLimit: true } } },
    });
    return subscription?.plan.userLimit ?? null;
  }

  private metadata(method: string, reason: string, tenantId: number) {
    return {
      caller: `TenantAdminsService.${method}`,
      reason,
      affectedModels: ['Tenant', 'User', 'Role'],
      correlationId: `tenant-${tenantId}`,
    };
  }

  private appendBypassAudit(
    tx: PlatformAuditedTenantBypassTransactionClient,
    tenantId: number,
    userId: number,
    operation: string,
    beforeValue: unknown,
    afterValue: unknown,
  ) {
    const event = this.auditEvents.create({
      actorDomain: 'PLATFORM',
      tenantId: undefined,
      success: true,
      params: { id: `${tenantId}:${userId}` },
      beforeValue,
      afterValue,
      description: operation,
    }, {
      module: 'tenant-admins',
      action: LogAction.UPDATE,
      semanticAction: 'TENANT_BYPASS',
      targetType: 'TenantAdmin',
      targetId: 'params.id',
      captureDiff: true,
      critical: true,
      excludePaths: ['password'],
    });
    return this.auditOutbox.append(tx, event);
  }

  private adminAuditState(admin: any) {
    return {
      id: admin.id,
      tenantId: admin.tenantId,
      username: admin.username,
      name: admin.name,
      email: admin.email,
      isEnabled: admin.isEnabled,
    };
  }

  private toAdminVo(admin: {
    id: number;
    username: string;
    name: string | null;
    email: string | null;
    isEnabled: boolean;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: admin.id,
      username: admin.username,
      name: admin.name,
      email: admin.email,
      isEnabled: admin.isEnabled,
      createdAt: admin.createdAt,
      updatedAt: admin.updatedAt,
    };
  }
}
