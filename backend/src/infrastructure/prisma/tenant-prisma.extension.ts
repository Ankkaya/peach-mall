import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { TenantRelationValidationInput } from './tenant-relation-policy';

export const TENANT_SCOPED_MODELS = [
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
] as const;

export type TenantScopedModel = (typeof TENANT_SCOPED_MODELS)[number];

type OperationArgs = Record<string, unknown>;

type TenantOperation = {
  model?: string;
  operation: string;
  args: OperationArgs;
};

const TENANT_SCOPED_MODEL_SET = new Set<string>(TENANT_SCOPED_MODELS);

const FILTER_OPERATIONS = new Set([
  'findMany',
  'findFirst',
  'findFirstOrThrow',
  'count',
  'aggregate',
  'groupBy',
  'updateMany',
  'updateManyAndReturn',
  'deleteMany',
]);

const UNIQUE_FILTER_OPERATIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'update',
  'delete',
  'upsert',
]);

const CREATE_OPERATIONS = new Set(['create', 'createMany', 'createManyAndReturn']);
const UPDATE_OPERATIONS = new Set(['update', 'updateMany', 'updateManyAndReturn']);
const SUPPORTED_TENANT_OPERATIONS = new Set([
  ...FILTER_OPERATIONS,
  ...UNIQUE_FILTER_OPERATIONS,
  ...CREATE_OPERATIONS,
]);

export function isTenantScopedModel(model?: string): model is TenantScopedModel {
  return !!model && TENANT_SCOPED_MODEL_SET.has(model);
}

export function transformTenantOperation(
  input: TenantOperation,
  requireTenantId: () => number,
): OperationArgs {
  if (!isTenantScopedModel(input.model)) {
    return input.args;
  }

  const tenantId = requireTenantId();
  if (!SUPPORTED_TENANT_OPERATIONS.has(input.operation)) {
    throw new BadRequestException(`不支持的租户数据操作: ${input.operation}`);
  }
  const args = { ...input.args };

  if (args.where !== undefined) {
    assertTenantReferences(args.where, tenantId);
  }

  if (FILTER_OPERATIONS.has(input.operation)) {
    args.where = scopeFilter(args.where, tenantId);
  } else if (UNIQUE_FILTER_OPERATIONS.has(input.operation)) {
    args.where = scopeUniqueFilter(args.where, tenantId);
  }

  if (CREATE_OPERATIONS.has(input.operation)) {
    args.data = scopeCreateData(args.data, tenantId);
  }

  if (UPDATE_OPERATIONS.has(input.operation)) {
    assertTenantIdIsNotMutated(args.data);
  }

  if (input.operation === 'upsert') {
    args.create = scopeCreateData(args.create, tenantId);
    assertTenantIdIsNotMutated(args.update);
  }

  return args;
}

export function createTenantPrismaExtension(
  requireTenantId: () => number,
  validateRelations: (input: TenantRelationValidationInput) => Promise<void> = async () => undefined,
) {
  return Prisma.defineExtension({
    name: 'mandatory-tenant-isolation',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const tenantId = isTenantScopedModel(model) ? requireTenantId() : 0;
          const scopedArgs = transformTenantOperation(
            { model, operation, args: args as OperationArgs },
            () => tenantId,
          );
          if (isTenantScopedModel(model)) {
            await validateRelations({
              model,
              operation,
              args: scopedArgs,
              tenantId,
            });
          }
          return query(scopedArgs as typeof args);
        },
      },
    },
  });
}

function scopeFilter(where: unknown, tenantId: number): Record<string, unknown> {
  if (where === undefined) {
    return { tenantId };
  }
  return { AND: [{ tenantId }, where] };
}

function scopeUniqueFilter(where: unknown, tenantId: number): Record<string, unknown> {
  if (!isRecord(where)) {
    return { tenantId };
  }
  return { ...where, tenantId };
}

function scopeCreateData(data: unknown, tenantId: number): unknown {
  if (Array.isArray(data)) {
    return data.map((item) => scopeCreateRecord(item, tenantId));
  }
  return scopeCreateRecord(data, tenantId);
}

function scopeCreateRecord(data: unknown, tenantId: number): unknown {
  if (!isRecord(data)) {
    return data;
  }
  assertTenantRelationIsNotSpecified(data);
  assertTenantReferences(data, tenantId);
  return { ...data, tenantId };
}

function assertTenantReferences(value: unknown, tenantId: number): void {
  if (Array.isArray(value)) {
    value.forEach((item) => assertTenantReferences(item, tenantId));
    return;
  }
  if (!isRecord(value)) {
    return;
  }

  for (const [key, nestedValue] of Object.entries(value)) {
    if (key === 'tenantId') {
      assertMatchingTenantConstraint(nestedValue, tenantId);
    } else {
      assertTenantReferences(nestedValue, tenantId);
    }
  }
}

function assertMatchingTenantConstraint(value: unknown, tenantId: number): void {
  const matchesDirectValue = value === tenantId;
  const matchesEqualsFilter =
    isRecord(value) &&
    Object.keys(value).length === 1 &&
    value.equals === tenantId;

  if (!matchesDirectValue && !matchesEqualsFilter) {
    throw new BadRequestException('请求租户与数据租户不一致');
  }
}

function assertTenantIdIsNotMutated(data: unknown): void {
  if (containsTenantIdKey(data) || containsTopLevelTenantRelation(data)) {
    throw new BadRequestException('禁止修改 tenantId');
  }
}

function assertTenantRelationIsNotSpecified(data: Record<string, unknown>): void {
  if (Object.prototype.hasOwnProperty.call(data, 'tenant')) {
    throw new BadRequestException('租户数据必须由当前租户上下文关联');
  }
}

function containsTopLevelTenantRelation(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some(
      (item) => isRecord(item) && Object.prototype.hasOwnProperty.call(item, 'tenant'),
    );
  }
  return isRecord(value) && Object.prototype.hasOwnProperty.call(value, 'tenant');
}

function containsTenantIdKey(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some(containsTenantIdKey);
  }
  if (!isRecord(value)) {
    return false;
  }
  return Object.entries(value).some(
    ([key, nestedValue]) => key === 'tenantId' || containsTenantIdKey(nestedValue),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
