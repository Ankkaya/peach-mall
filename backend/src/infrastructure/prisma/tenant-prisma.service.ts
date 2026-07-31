import { BadRequestException, Injectable } from '@nestjs/common';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { PrismaService } from './prisma.service';
import { createTenantPrismaExtension } from './tenant-prisma.extension';
import { TenantRelationPolicy } from './tenant-relation-policy';

function createTenantPrismaClient(
  prisma: PrismaService,
  tenantContext: TenantContextService,
  relationPolicy: TenantRelationPolicy,
) {
  return prisma.$extends(
    createTenantPrismaExtension(
      () => tenantContext.requireTenantId(),
      (input) => relationPolicy.validate(input),
    ),
  );
}

type TenantPrismaClient = ReturnType<typeof createTenantPrismaClient>;

export type TenantPrismaTransactionClient = Pick<
  TenantPrismaClient,
  'user' | 'role' | 'tenantMenuGrant' | 'roleMenuGrant' | 'auditOutbox'
>;

export type TenantLogRestoreTransactionClient = Pick<
  TenantPrismaClient,
  'operationLog' | 'loginLog' | 'logArchiveRestoreStage'
>;

@Injectable()
export class TenantPrismaService {
  private readonly client: TenantPrismaClient;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
    relationPolicy: TenantRelationPolicy,
  ) {
    this.client = createTenantPrismaClient(this.prisma, tenantContext, relationPolicy);
  }

  get user() {
    return this.client.user;
  }

  get role() {
    return this.client.role;
  }

  get menu() {
    return this.client.menu;
  }

  get tenantMenuGrant() {
    return this.client.tenantMenuGrant;
  }

  get roleMenuGrant() {
    return this.client.roleMenuGrant;
  }

  get systemSetting() {
    return this.client.systemSetting;
  }

  get dictionaryType() {
    return this.client.dictionaryType;
  }

  get dictionaryItem() {
    return this.client.dictionaryItem;
  }

  get operationLog() {
    return this.client.operationLog;
  }

  get loginLog() {
    return this.client.loginLog;
  }

  get uploadRecord() {
    return this.client.uploadRecord;
  }

  get apiAccessLog() {
    return this.client.apiAccessLog;
  }

  get apiErrorLog() {
    return this.client.apiErrorLog;
  }

  get frontendErrorLog() {
    return this.client.frontendErrorLog;
  }

  get jobExecutionLog() {
    return this.client.jobExecutionLog;
  }

  get alertEvent() {
    return this.client.alertEvent;
  }

  get auditOutbox() {
    return this.client.auditOutbox;
  }

  get logDeadLetter() {
    return this.client.logDeadLetter;
  }

  get logArchiveManifest() {
    return this.client.logArchiveManifest;
  }

  get logArchiveRestoreStage() {
    return this.client.logArchiveRestoreStage;
  }

  get logExportFile() {
    return this.client.logExportFile;
  }

  get logRetentionRun() {
    return this.client.logRetentionRun;
  }

  getTenantId(): number | undefined {
    return this.tenantContext.getTenantId();
  }

  requireTenantId(): number {
    return this.tenantContext.requireTenantId();
  }

  async runInTransaction<T>(
    callback: (client: TenantPrismaTransactionClient) => Promise<T>,
  ): Promise<T> {
    const tenantId = this.requireTenantId();
    return this.client.$transaction(async (transaction) => {
      if (this.requireTenantId() !== tenantId) {
        throw new BadRequestException('租户事务上下文发生变化');
      }
      return callback(transaction as TenantPrismaTransactionClient);
    });
  }

  async runLogRestoreTransaction<T>(
    callback: (client: TenantLogRestoreTransactionClient) => Promise<T>,
  ): Promise<T> {
    const tenantId = this.requireTenantId();
    return this.client.$transaction(async (transaction) => {
      if (this.requireTenantId() !== tenantId) {
        throw new BadRequestException('租户日志恢复事务上下文发生变化');
      }
      const scoped = transaction as TenantLogRestoreTransactionClient;
      return callback({
        operationLog: scoped.operationLog,
        loginLog: scoped.loginLog,
        logArchiveRestoreStage: scoped.logArchiveRestoreStage,
      });
    });
  }

  async getTenantOwnerId(): Promise<number | null> {
    const tenantId = this.requireTenantId();
    const tenant = await this.prisma.tenant.findFirst({
      where: { id: tenantId, deletedAt: null },
      select: { ownerUserId: true },
    });
    return tenant?.ownerUserId ?? null;
  }

  withTenantWhere<T extends Record<string, unknown> | undefined>(
    where?: T,
  ): (T extends undefined ? { tenantId: number } : T & { tenantId: number }) {
    const tenantId = this.requireTenantId();
    if (where?.tenantId !== undefined && where.tenantId !== tenantId) {
      throw new BadRequestException('请求租户与数据租户不一致');
    }
    return {
      ...(where ?? {}),
      tenantId,
    } as T extends undefined ? { tenantId: number } : T & { tenantId: number };
  }

  withTenantData<T extends object>(data: T): T & { tenantId: number } {
    const tenantId = this.requireTenantId();
    this.assertTenantData(data as Record<string, unknown>, tenantId);
    return { ...data, tenantId };
  }

  withTenantCreateManyData<T extends object>(data: T[]): Array<T & { tenantId: number }> {
    const tenantId = this.requireTenantId();
    return data.map((item) => {
      this.assertTenantData(item as Record<string, unknown>, tenantId);
      return { ...item, tenantId };
    });
  }

  private assertTenantData(data: Record<string, unknown>, tenantId: number): void {
    if (data.tenantId !== undefined && data.tenantId !== tenantId) {
      throw new BadRequestException('请求租户与数据租户不一致');
    }
  }
}
