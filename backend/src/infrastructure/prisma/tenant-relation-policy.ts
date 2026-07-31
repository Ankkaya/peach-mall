import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';

type RelationTarget = 'role' | 'user' | 'menu' | 'dictionaryType';

// This is the single allowlist shared by the query extension and relation
// validator. Adding a tenant-owned delegate therefore cannot silently bypass
// either boundary.
export const TENANT_RELATION_POLICY_MODELS = [
  'User',
  'Role',
  'Menu',
  'TenantMenuGrant',
  'RoleMenuGrant',
  'SystemSetting',
  'DictionaryType',
  'DictionaryItem',
  'OperationLog',
  'LoginLog',
  'UploadRecord',
  'ApiAccessLog',
  'ApiErrorLog',
  'FrontendErrorLog',
  'JobExecutionLog',
  'AlertEvent',
  'AuditOutbox',
  'LogDeadLetter',
  'LogArchiveManifest',
  'LogArchiveRestoreStage',
  'LogExportFile',
  'LogRetentionRun',
] as const;

const TENANT_USER_REFERENCE_FIELDS: Readonly<Record<string, readonly string[]>> = {
  OperationLog: ['userId'],
  LoginLog: ['userId'],
  UploadRecord: ['userId'],
  ApiAccessLog: ['userId'],
  ApiErrorLog: ['userId', 'processedByUserId'],
  FrontendErrorLog: ['userId', 'processedByUserId'],
  JobExecutionLog: ['actorId'],
  AlertEvent: ['acknowledgedByUserId'],
  AuditOutbox: ['actorId'],
  LogArchiveManifest: ['createdByUserId'],
  LogArchiveRestoreStage: ['stagedByUserId', 'mergedByUserId'],
  LogExportFile: ['requestedByUserId'],
  LogRetentionRun: ['initiatedByUserId'],
};

export interface TenantRelationValidationInput {
  model?: string;
  operation: string;
  args: Record<string, unknown>;
  tenantId: number;
}

const UNSUPPORTED_NESTED_MUTATIONS = new Set([
  'create',
  'createMany',
  'update',
  'updateMany',
  'upsert',
  'delete',
  'deleteMany',
  'connectOrCreate',
]);

@Injectable()
export class TenantRelationPolicy {
  constructor(private readonly prisma: PrismaService) {}

  async validate(input: TenantRelationValidationInput): Promise<void> {
    const records = this.getWriteRecords(input.operation, input.args);
    if (records.length === 0) return;

    const ids = new Map<RelationTarget, Set<number>>();
    for (const record of records) {
      this.collectModelRelations(input.model, record, ids);
    }

    await Promise.all(
      [...ids.entries()].map(([target, targetIds]) =>
        this.assertTargetsBelongToTenant(target, [...targetIds], input.tenantId),
      ),
    );
  }

  private getWriteRecords(
    operation: string,
    args: Record<string, unknown>,
  ): Record<string, unknown>[] {
    const values: unknown[] = [];
    if (
      [
        'create',
        'update',
        'createMany',
        'createManyAndReturn',
        'updateMany',
        'updateManyAndReturn',
      ].includes(operation)
    ) {
      values.push(args.data);
    } else if (operation === 'upsert') {
      values.push(args.create, args.update);
    }
    return values.flatMap((value) =>
      Array.isArray(value) ? value.filter(isRecord) : isRecord(value) ? [value] : [],
    );
  }

  private collectModelRelations(
    model: string | undefined,
    data: Record<string, unknown>,
    ids: Map<RelationTarget, Set<number>>,
  ): void {
    for (const field of TENANT_USER_REFERENCE_FIELDS[model ?? ''] ?? []) {
      this.collectScalarForeignKey(data[field], 'user', ids);
    }

    if (model === 'User') {
      this.collectRelationEnvelope(data.roles, 'role', ids);
    } else if (model === 'Role') {
      this.collectRelationEnvelope(data.menus, 'menu', ids);
      this.collectRelationEnvelope(data.users, 'user', ids);
    } else if (model === 'Menu') {
      this.collectScalarForeignKey(data.parentId, 'menu', ids);
      this.collectRelationEnvelope(data.parent, 'menu', ids);
      this.collectRelationEnvelope(data.children, 'menu', ids);
      this.collectRelationEnvelope(data.roles, 'role', ids);
    } else if (model === 'RoleMenuGrant') {
      this.collectScalarForeignKey(data.roleId, 'role', ids);
    } else if (model === 'DictionaryItem') {
      this.collectScalarForeignKey(data.typeId, 'dictionaryType', ids);
      this.collectRelationEnvelope(data.type, 'dictionaryType', ids);
    }
  }

  private collectScalarForeignKey(
    value: unknown,
    target: RelationTarget,
    ids: Map<RelationTarget, Set<number>>,
  ): void {
    if (value === undefined || value === null) return;
    const resolved = isRecord(value) && Object.keys(value).length === 1 ? value.set : value;
    if (resolved === null || resolved === undefined) return;
    this.addId(resolved, target, ids);
  }

  private collectRelationEnvelope(
    value: unknown,
    target: RelationTarget,
    ids: Map<RelationTarget, Set<number>>,
  ): void {
    if (value === undefined) return;
    if (!isRecord(value)) {
      throw new BadRequestException('不支持的租户关系写入');
    }

    for (const key of Object.keys(value)) {
      if (UNSUPPORTED_NESTED_MUTATIONS.has(key)) {
        throw new BadRequestException(`不支持的租户嵌套关系操作: ${key}`);
      }
      if (!['set', 'connect', 'disconnect'].includes(key)) {
        throw new BadRequestException(`不支持的租户关系操作: ${key}`);
      }
    }

    for (const key of ['set', 'connect', 'disconnect'] as const) {
      const selectors = value[key];
      if (
        selectors === undefined ||
        selectors === null ||
        selectors === true ||
        selectors === false
      ) {
        continue;
      }
      const list = Array.isArray(selectors) ? selectors : [selectors];
      for (const selector of list) {
        if (!isRecord(selector) || typeof selector.id !== 'number') {
          throw new BadRequestException('租户关系写入必须使用数字 id');
        }
        this.addId(selector.id, target, ids);
      }
    }
  }

  private addId(
    value: unknown,
    target: RelationTarget,
    ids: Map<RelationTarget, Set<number>>,
  ): void {
    if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
      throw new BadRequestException('租户关系写入必须使用有效数字 id');
    }
    const targetIds = ids.get(target) ?? new Set<number>();
    targetIds.add(value);
    ids.set(target, targetIds);
  }

  private async assertTargetsBelongToTenant(
    target: RelationTarget,
    ids: number[],
    tenantId: number,
  ): Promise<void> {
    if (ids.length === 0) return;
    const where = { id: { in: ids }, tenantId, deletedAt: null };
    const count = await this.countTargets(target, where);
    if (count !== ids.length) {
      throw new BadRequestException('关联数据不存在或不属于当前租户');
    }
  }

  private countTargets(
    target: RelationTarget,
    where: { id: { in: number[] }; tenantId: number; deletedAt: null },
  ): Promise<number> {
    switch (target) {
      case 'role':
        return this.prisma.role.count({ where });
      case 'user':
        return this.prisma.user.count({ where });
      case 'menu':
        return this.prisma.menu.count({ where });
      case 'dictionaryType':
        return this.prisma.dictionaryType.count({ where });
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
