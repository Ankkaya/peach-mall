import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PlatformOperationAction, Prisma } from '@prisma/client';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { PrismaService } from './prisma.service';

const BYPASS_MODEL_NAMES = [
  'tenant',
  'user',
  'role',
  'menu',
  'tenantMenuGrant',
  'roleMenuGrant',
  'dictionaryType',
  'dictionaryItem',
  'systemSetting',
  'tenantSubscription',
  'warehouse',
] as const;

const BYPASS_AFFECTED_MODEL_BY_DELEGATE = {
  tenant: 'Tenant',
  user: 'User',
  role: 'Role',
  menu: 'Menu',
  tenantMenuGrant: 'TenantMenuGrant',
  roleMenuGrant: 'RoleMenuGrant',
  dictionaryType: 'DictionaryType',
  dictionaryItem: 'DictionaryItem',
  systemSetting: 'SystemSetting',
  tenantSubscription: 'TenantSubscription',
  warehouse: 'Warehouse',
} as const satisfies Record<BypassModelName, string>;

const ALLOWED_AFFECTED_MODELS = new Set<string>(
  Object.values(BYPASS_AFFECTED_MODEL_BY_DELEGATE),
);
const STABLE_CALLER_PATTERN = /^[A-Za-z0-9_.:-]+$/;
const SAFE_CORRELATION_ID_PATTERN = /^[A-Za-z0-9_.:-]+$/;
const MAX_CALLER_LENGTH = 160;
const MAX_REASON_LENGTH = 500;
const MAX_CORRELATION_ID_LENGTH = 200;

type BypassModelName = (typeof BYPASS_MODEL_NAMES)[number];

export type PlatformTenantBypassTransactionClient = Pick<
  Prisma.TransactionClient,
  BypassModelName
>;

export type PlatformAuditedTenantBypassTransactionClient =
  PlatformTenantBypassTransactionClient &
  Pick<Prisma.TransactionClient, 'auditOutbox'>;

export type PlatformTransactionClient = Pick<
  Prisma.TransactionClient,
  'platformUser' | 'platformSetting' | 'auditOutbox' | 'saasPlan' | 'saasPlanMenuGrant'
>;

export type PlatformLogRestoreTransactionClient = Pick<
  Prisma.TransactionClient,
  'platformOperationLog' | 'platformLoginLog' | 'logArchiveRestoreStage'
>;

export type PlatformTenantBypassClient = PlatformTenantBypassTransactionClient & {
  $transaction<T>(
    callback: (client: PlatformAuditedTenantBypassTransactionClient) => Promise<T>,
  ): Promise<T>;
};

export interface TenantBypassMetadata {
  caller: string;
  reason: string;
  affectedModels: string[];
  correlationId?: string;
}

type BypassContext = Required<TenantBypassMetadata>;

@Injectable()
export class PlatformPrismaService {
  private readonly logger = new Logger(PlatformPrismaService.name);
  private readonly bypassContext = new AsyncLocalStorage<BypassContext>();

  constructor(private readonly prisma: PrismaService) {}

  async checkHealth(): Promise<void> {
    await this.prisma.$queryRaw`SELECT 1`;
  }

  get platformUser() {
    return this.prisma.platformUser;
  }

  get platformSetting() {
    return this.prisma.platformSetting;
  }

  get saasPlan() {
    return this.prisma.saasPlan;
  }

  get saasPlanMenuGrant() {
    return this.prisma.saasPlanMenuGrant;
  }

  get tenantSubscription() {
    return this.prisma.tenantSubscription;
  }

  get platformOperationLog() {
    return this.prisma.platformOperationLog;
  }

  get platformLoginLog() {
    return this.prisma.platformLoginLog;
  }

  get apiAccessLog() {
    return this.prisma.apiAccessLog;
  }

  get apiErrorLog() {
    return this.prisma.apiErrorLog;
  }

  get frontendErrorLog() {
    return this.prisma.frontendErrorLog;
  }

  get jobExecutionLog() {
    return this.prisma.jobExecutionLog;
  }

  get alertEvent() {
    return this.prisma.alertEvent;
  }

  get auditOutbox() {
    return this.prisma.auditOutbox;
  }

  get logDeadLetter() {
    return this.prisma.logDeadLetter;
  }

  get logArchiveManifest() {
    return this.prisma.logArchiveManifest;
  }

  get logArchiveRestoreStage() {
    return this.prisma.logArchiveRestoreStage;
  }

  get logExportFile() {
    return this.prisma.logExportFile;
  }

  get logRetentionRun() {
    return this.prisma.logRetentionRun;
  }

  get systemMenu() {
    return this.prisma.systemMenu;
  }

  runInTransaction<T>(
    callback: (client: PlatformTransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction((transaction) => callback({
      platformUser: transaction.platformUser,
      platformSetting: transaction.platformSetting,
      auditOutbox: transaction.auditOutbox,
      saasPlan: transaction.saasPlan,
      saasPlanMenuGrant: transaction.saasPlanMenuGrant,
    }));
  }

  runLogRestoreTransaction<T>(
    callback: (client: PlatformLogRestoreTransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction((transaction) => callback({
      platformOperationLog: transaction.platformOperationLog,
      platformLoginLog: transaction.platformLoginLog,
      logArchiveRestoreStage: transaction.logArchiveRestoreStage,
    }));
  }

  async runWithTenantBypass<T>(
    metadata: TenantBypassMetadata,
    callback: (client: PlatformTenantBypassClient) => Promise<T>,
  ): Promise<T> {
    const context = this.normalizeMetadata(metadata);
    const audit = await this.prisma.platformOperationLog.create({
      data: {
        action: PlatformOperationAction.OTHER,
        module: 'tenant-bypass',
        semanticAction: 'TENANT_BYPASS',
        source: context.caller,
        targetType: context.affectedModels.join(','),
        targetId: context.correlationId,
        description: `${context.caller}: ${context.reason}`,
        requestBody: JSON.stringify(context),
        success: false,
      },
    });

    let result: T;
    try {
      result = await this.bypassContext.run(context, () =>
        callback(this.createBypassClient(context)),
      );
    } catch (error) {
      try {
        await this.prisma.platformOperationLog.update({
          where: { id: audit.id },
          data: {
            success: false,
            error: error instanceof Error ? error.name : 'UnknownError',
          },
        });
      } catch (auditError) {
        this.logger.error('租户绕过失败审计更新失败', auditError);
      }
      throw error;
    }

    await this.prisma.platformOperationLog.update({
      where: { id: audit.id },
      data: { success: true, error: null },
    });
    return result;
  }

  private normalizeMetadata(metadata: TenantBypassMetadata): BypassContext {
    const caller = typeof metadata?.caller === 'string' ? metadata.caller.trim() : '';
    const reason = typeof metadata?.reason === 'string'
      ? metadata.reason.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
      : '';
    const affectedModels = Array.from(
      new Set(
        Array.isArray(metadata?.affectedModels)
          ? metadata.affectedModels
              .filter((model): model is string => typeof model === 'string')
              .map((model) => model.trim())
              .filter(Boolean)
          : [],
      ),
    );
    const correlationId = typeof metadata?.correlationId === 'string'
      ? metadata.correlationId.trim() || randomUUID()
      : randomUUID();

    if (!caller || !reason || affectedModels.length === 0) {
      throw new BadRequestException('租户绕过必须提供调用方、原因和影响模型');
    }
    if (caller.length > MAX_CALLER_LENGTH || !STABLE_CALLER_PATTERN.test(caller)) {
      throw new BadRequestException('租户绕过调用方必须是稳定的程序标识');
    }
    if (reason.length > MAX_REASON_LENGTH) {
      throw new BadRequestException('租户绕过原因过长');
    }
    if (
      correlationId.length > MAX_CORRELATION_ID_LENGTH ||
      !SAFE_CORRELATION_ID_PATTERN.test(correlationId)
    ) {
      throw new BadRequestException('租户绕过关联 ID 格式无效');
    }
    if (affectedModels.some((model) => !ALLOWED_AFFECTED_MODELS.has(model))) {
      throw new BadRequestException('租户绕过包含未授权的影响模型');
    }

    return { caller, reason, affectedModels, correlationId };
  }

  private createBypassClient(context: BypassContext): PlatformTenantBypassClient {
    const transactionClient = this.createTransactionClient(this.prisma, context);
    return {
      ...transactionClient,
      $transaction: <T>(
        callback: (client: PlatformAuditedTenantBypassTransactionClient) => Promise<T>,
      ) => {
        this.assertActiveContext(context);
        return this.prisma.$transaction((transaction) =>
          callback({
            ...this.createTransactionClient(transaction, context),
            auditOutbox: transaction.auditOutbox,
          }),
        );
      },
    };
  }

  private createTransactionClient(
    source: PlatformTenantBypassTransactionClient,
    context: BypassContext,
  ): PlatformTenantBypassTransactionClient {
    return {
      tenant: this.guardDelegate(source.tenant, 'tenant', context),
      user: this.guardDelegate(source.user, 'user', context),
      role: this.guardDelegate(source.role, 'role', context),
      menu: this.guardDelegate(source.menu, 'menu', context),
      tenantMenuGrant: this.guardDelegate(
        source.tenantMenuGrant,
        'tenantMenuGrant',
        context,
      ),
      roleMenuGrant: this.guardDelegate(source.roleMenuGrant, 'roleMenuGrant', context),
      dictionaryType: this.guardDelegate(source.dictionaryType, 'dictionaryType', context),
      dictionaryItem: this.guardDelegate(source.dictionaryItem, 'dictionaryItem', context),
      systemSetting: this.guardDelegate(source.systemSetting, 'systemSetting', context),
      tenantSubscription: this.guardDelegate(
        source.tenantSubscription,
        'tenantSubscription',
        context,
      ),
      warehouse: this.guardDelegate(source.warehouse, 'warehouse', context),
    };
  }

  private guardDelegate<T extends object>(
    delegate: T,
    model: BypassModelName,
    context: BypassContext,
  ): T {
    // A real Prisma client always exposes every delegate. The fallback keeps
    // narrow partial clients usable in unit tests without weakening guards on
    // any delegate that is actually accessed.
    const targetDelegate = delegate ?? ({} as T);
    return new Proxy(targetDelegate, {
      get: (target, property, receiver) => {
        this.assertActiveContext(context);
        this.assertAffectedModelDeclared(model, context);
        const value = Reflect.get(target, property, receiver);
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          this.assertActiveContext(context);
          this.assertAffectedModelDeclared(model, context);
          return Reflect.apply(value, target, args);
        };
      },
    });
  }

  private assertActiveContext(expected: BypassContext): void {
    if (this.bypassContext.getStore() !== expected) {
      throw new BadRequestException('租户绕过客户端只能在已审计回调内使用');
    }
  }

  private assertAffectedModelDeclared(model: BypassModelName, context: BypassContext): void {
    const affectedModel = BYPASS_AFFECTED_MODEL_BY_DELEGATE[model];
    if (!context.affectedModels.includes(affectedModel)) {
      throw new BadRequestException(`租户绕过未声明影响模型: ${affectedModel}`);
    }
  }
}
