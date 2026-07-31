import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { PlatformPrismaService } from './platform-prisma.service';
import { TenantPrismaService } from './tenant-prisma.service';
import {
  TENANT_RELATION_POLICY_MODELS,
  TenantRelationPolicy,
} from './tenant-relation-policy';
import { TENANT_SCOPED_MODELS, transformTenantOperation } from './tenant-prisma.extension';

const OBSERVABILITY_TENANT_MODELS = [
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

describe('observability persistence schema', () => {
  const schema = readFileSync(join(process.cwd(), 'prisma/schema.prisma'), 'utf8');
  const migration = readFileSync(
    join(
      process.cwd(),
      'prisma/migrations/20260731010000_add_observability_core/migration.sql',
    ),
    'utf8',
  );
  const taskNineMigration = readFileSync(
    join(
      process.cwd(),
      'prisma/migrations/20260731020000_add_log_restore_and_export/migration.sql',
    ),
    'utf8',
  );
  const hardeningMigration = readFileSync(
    join(
      process.cwd(),
      'prisma/migrations/20260731030000_harden_log_archive_workflows/migration.sql',
    ),
    'utf8',
  );

  it('declares the stable workflow enums and every approved model', () => {
    for (const enumName of [
      'ActorDomain',
      'LogProcessStatus',
      'AlertLifecycle',
      'DeliveryStatus',
      'RetentionRunStatus',
    ]) {
      expect(schema).toMatch(new RegExp(`enum\\s+${enumName}\\s*\\{`));
    }

    for (const modelName of [
      ...OBSERVABILITY_TENANT_MODELS,
      'PlatformLoginLog',
    ]) {
      expect(schema).toMatch(new RegExp(`model\\s+${modelName}\\s*\\{`));
      expect(`${migration}\n${taskNineMigration}`).toContain(`CREATE TABLE "${modelName}"`);
    }
  });

  it('keeps actor-domain tenant IDs nullable while tenant operations fail closed and inject scope', () => {
    for (const modelName of OBSERVABILITY_TENANT_MODELS) {
      expect(TENANT_SCOPED_MODELS).toContain(modelName);
      expect(TENANT_RELATION_POLICY_MODELS).toContain(modelName);
      expect(schema).toMatch(
        new RegExp(`model\\s+${modelName}\\s*\\{[\\s\\S]*?tenantId\\s+Int\\?`),
      );
      expect(
        transformTenantOperation(
          { model: modelName, operation: 'findMany', args: {} },
          () => 7,
        ).where,
      ).toEqual({ tenantId: 7 });
      expect(() =>
        transformTenantOperation(
          { model: modelName, operation: 'findMany', args: {} },
          () => {
            throw new Error('missing tenant context');
          },
        ),
      ).toThrow('missing tenant context');
    }
  });

  it('exposes tenant delegates without exposing platform-only delegates', () => {
    const fakePrisma = createFakePrisma();
    const context = new TenantContextService();
    const tenantPrisma = new TenantPrismaService(
      fakePrisma as never,
      context,
      new TenantRelationPolicy(fakePrisma as never),
    );
    const platformPrisma = new PlatformPrismaService(fakePrisma as never);

    for (const delegate of [
      'apiAccessLog',
      'apiErrorLog',
      'frontendErrorLog',
      'jobExecutionLog',
      'alertEvent',
      'auditOutbox',
      'logDeadLetter',
      'logArchiveManifest',
      'logArchiveRestoreStage',
      'logExportFile',
      'logRetentionRun',
    ]) {
      expect((tenantPrisma as unknown as Record<string, unknown>)[delegate]).toBeDefined();
    }

    expect((tenantPrisma as unknown as Record<string, unknown>).platformLoginLog).toBeUndefined();
    expect((tenantPrisma as unknown as Record<string, unknown>).platformOperationLog).toBeUndefined();
    expect(platformPrisma.platformLoginLog).toBeDefined();

    expect(
      context.run({ tenantId: 7 }, () =>
        tenantPrisma.withTenantData({ eventId: 'evt-1' }),
      ),
    ).toEqual(expect.objectContaining({ tenantId: 7, eventId: 'evt-1' }));
  });

  it('uses scoped restore staging and durable export identities', () => {
    expect(schema).toMatch(/@@unique\(\[archiveId, eventId\]\)/);
    expect(taskNineMigration).toContain('LogArchiveRestoreStage_archiveId_eventId_key');
    expect(taskNineMigration).toContain('LogExportFile_jobId_key');
    expect(taskNineMigration).toContain('LogExportFile_objectKey_key');
    expect(taskNineMigration).toContain('LogExportFile_expiresAt_idx');
    expect(taskNineMigration.indexOf('DETACH PARTITION "ApiAccessLog_default"'))
      .toBeLessThan(taskNineMigration.indexOf('CREATE TABLE %I PARTITION OF "ApiAccessLog"'));
    expect(taskNineMigration).toContain('INSERT INTO "ApiAccessLog" SELECT * FROM %I');
  });

  it('backfills every legacy semantic log event id before enforcing non-null defaults', () => {
    for (const modelName of ['OperationLog', 'LoginLog', 'PlatformOperationLog']) {
      expect(schema).toMatch(
        new RegExp(`model\\s+${modelName}\\s*\\{[\\s\\S]*?eventId\\s+String\\s+@unique\\s+@default\\(uuid\\(\\)\\)`),
      );
      expect(hardeningMigration).toContain(`UPDATE "${modelName}"`);
      expect(hardeningMigration.indexOf(`UPDATE "${modelName}"`))
        .toBeLessThan(hardeningMigration.indexOf(`ALTER TABLE "${modelName}"`));
      expect(hardeningMigration).toContain('ALTER COLUMN "eventId" SET NOT NULL');
    }
    expect(hardeningMigration).toMatch(/legacy:operation:/);
    expect(hardeningMigration).toMatch(/legacy:login:/);
    expect(hardeningMigration).toMatch(/legacy:platform-operation:/);
  });

  it('uses a partition-compatible API access identity in Prisma and SQL', () => {
    expect(schema).toMatch(
      /model\s+ApiAccessLog\s*\{[\s\S]*?@@id\(\[id, createdAt\]\)[\s\S]*?\}/,
    );
    expect(migration).toMatch(
      /CREATE TABLE "ApiAccessLog"[\s\S]*?PRIMARY KEY \("id", "createdAt"\)[\s\S]*?PARTITION BY RANGE \("createdAt"\)/,
    );
    expect(migration).toContain('create_api_access_log_partition');
    expect(migration).toMatch(/CURRENT_DATE/);
    expect(migration).toMatch(/DEFAULT/);
  });

  it('originally adds nullable idempotency keys before the hardening backfill', () => {
    for (const table of ['OperationLog', 'LoginLog', 'PlatformOperationLog']) {
      const alterBlock = migration.match(
        new RegExp(`ALTER TABLE "${table}"([\\s\\S]*?);`),
      )?.[1];
      expect(alterBlock).toContain('ADD COLUMN "eventId" TEXT');
      expect(alterBlock).not.toContain('ADD COLUMN "eventId" TEXT NOT NULL');
      expect(migration).toMatch(
        new RegExp(`CREATE UNIQUE INDEX "${table}_eventId_key"[\\s\\S]*?"eventId"`),
      );
      expect(migration).toMatch(
        new RegExp(`ALTER TABLE "${table}"[\\s\\S]*?ADD COLUMN "eventId" TEXT`),
      );
    }
  });
});

function createFakePrisma() {
  const delegate = { findMany: jest.fn() };
  const client = new Proxy(
    {},
    {
      get: () => delegate,
    },
  );
  return new Proxy(
    { $extends: jest.fn(() => client) },
    {
      get(target, property, receiver) {
        if (Reflect.has(target, property)) return Reflect.get(target, property, receiver);
        return delegate;
      },
    },
  );
}
