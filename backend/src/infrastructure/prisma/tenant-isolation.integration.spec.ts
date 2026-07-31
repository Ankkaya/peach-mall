import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { PlatformPrismaService } from './platform-prisma.service';
import { PrismaService } from './prisma.service';
import { TenantPrismaService } from './tenant-prisma.service';
import { TenantRelationPolicy } from './tenant-relation-policy';

const databaseUrl = process.env.DATABASE_URL;
const databaseReachable = databaseUrl ? canReachDatabase(databaseUrl) : false;
const mustRunInCi = process.env.CI === 'true';
const runIntegration = !!databaseUrl && (databaseReachable || mustRunInCi);
const describePostgres = runIntegration ? describe : describe.skip;

if (databaseUrl && !databaseReachable && !mustRunInCi) {
  console.warn(
    '[tenant-isolation.integration] PostgreSQL is unreachable; skipping outside CI.',
  );
}

describePostgres('tenant isolation against PostgreSQL', () => {
  const uniqueToken = randomUUID().replaceAll('-', '');
  const uniquePrefix = `tenant_it_${uniqueToken}`;
  const recordIdBase = 1_000_000_000 + Number.parseInt(uniqueToken.slice(0, 7), 16);
  const bypassCorrelationId = `${uniquePrefix}:bypass`;
  const tenantContext = new TenantContextService();
  let prisma: PrismaService;
  let tenantPrisma: TenantPrismaService;
  let platformPrisma: PlatformPrismaService;
  let ids: {
    tenantA: number;
    tenantB: number;
    userA: number;
    userB: number;
    roleA: number;
    roleB: number;
    menuParentA: number;
    menuChildA: number;
    menuB: number;
    dictionaryTypeA: number;
    dictionaryTypeB: number;
    dictionaryItemA: number;
  };

  beforeAll(async () => {
    prisma = new PrismaService(tenantContext);
    await prisma.$connect();
    tenantPrisma = new TenantPrismaService(
      prisma,
      tenantContext,
      new TenantRelationPolicy(prisma),
    );
    platformPrisma = new PlatformPrismaService(prisma);

    ids = await prisma.$transaction(async (transaction) => {
      const tenantA = await transaction.tenant.create({
        data: { id: recordIdBase, name: `${uniquePrefix}-A`, code: `${uniquePrefix}_a` },
      });
      const tenantB = await transaction.tenant.create({
        data: { id: recordIdBase + 1, name: `${uniquePrefix}-B`, code: `${uniquePrefix}_b` },
      });
      const roleA = await transaction.role.create({
        data: {
          id: recordIdBase,
          tenantId: tenantA.id,
          name: `${uniquePrefix}-role-A`,
          code: `${uniquePrefix}_role_a`,
        },
      });
      const roleB = await transaction.role.create({
        data: {
          id: recordIdBase + 1,
          tenantId: tenantB.id,
          name: `${uniquePrefix}-role-B`,
          code: `${uniquePrefix}_role_b`,
        },
      });
      const menuParentA = await transaction.menu.create({
        data: {
          id: recordIdBase,
          tenantId: tenantA.id,
          name: `${uniquePrefix}-parent-A`,
        },
      });
      const menuChildA = await transaction.menu.create({
        data: {
          id: recordIdBase + 1,
          tenantId: tenantA.id,
          name: `${uniquePrefix}-child-A`,
          parentId: menuParentA.id,
        },
      });
      const menuB = await transaction.menu.create({
        data: {
          id: recordIdBase + 2,
          tenantId: tenantB.id,
          name: `${uniquePrefix}-menu-B`,
        },
      });
      await transaction.role.update({
        where: { id: roleA.id },
        data: { menus: { connect: { id: menuChildA.id } } },
      });
      const userA = await transaction.user.create({
        data: {
          id: recordIdBase,
          tenantId: tenantA.id,
          username: `${uniquePrefix}_user_a`,
          password: 'integration-only',
          name: `${uniquePrefix}-user-A`,
          roles: { connect: { id: roleA.id } },
        },
      });
      const userB = await transaction.user.create({
        data: {
          id: recordIdBase + 1,
          tenantId: tenantB.id,
          username: `${uniquePrefix}_user_b`,
          password: 'integration-only',
          name: `${uniquePrefix}-user-B`,
          roles: { connect: { id: roleB.id } },
        },
      });
      const dictionaryTypeA = await transaction.dictionaryType.create({
        data: {
          id: recordIdBase,
          tenantId: tenantA.id,
          name: `${uniquePrefix}-type-A`,
          code: `${uniquePrefix}_type_a`,
        },
      });
      const dictionaryTypeB = await transaction.dictionaryType.create({
        data: {
          id: recordIdBase + 1,
          tenantId: tenantB.id,
          name: `${uniquePrefix}-type-B`,
          code: `${uniquePrefix}_type_b`,
        },
      });
      const dictionaryItemA = await transaction.dictionaryItem.create({
        data: {
          id: recordIdBase,
          tenantId: tenantA.id,
          typeId: dictionaryTypeA.id,
          label: `${uniquePrefix}-item-A`,
          value: `${uniquePrefix}_item_a`,
        },
      });

      return {
        tenantA: tenantA.id,
        tenantB: tenantB.id,
        userA: userA.id,
        userB: userB.id,
        roleA: roleA.id,
        roleB: roleB.id,
        menuParentA: menuParentA.id,
        menuChildA: menuChildA.id,
        menuB: menuB.id,
        dictionaryTypeA: dictionaryTypeA.id,
        dictionaryTypeB: dictionaryTypeB.id,
        dictionaryItemA: dictionaryItemA.id,
      };
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      await cleanupOwnRecords(prisma, uniquePrefix);
    } finally {
      await prisma.onModuleDestroy();
    }
  });

  it('prevents tenant A from reading, updating, or deleting tenant B rows', async () => {
    const crossTenantRead = await tenantContext.run({ tenantId: ids.tenantA }, async () =>
      await tenantPrisma.user.findFirst({ where: { id: ids.userB } }),
    );
    expect(crossTenantRead).toBeNull();

    await expect(
      tenantContext.run({ tenantId: ids.tenantA }, async () =>
        await tenantPrisma.user.update({
          where: { id: ids.userB },
          data: { name: `${uniquePrefix}-intrusion` },
        }),
      ),
    ).rejects.toThrow();
    await expect(
      tenantContext.run({ tenantId: ids.tenantA }, async () =>
        await tenantPrisma.user.delete({ where: { id: ids.userB } }),
      ),
    ).rejects.toThrow();

    const untouchedUser = await prisma.user.findUnique({ where: { id: ids.userB } });
    expect(untouchedUser).toMatchObject({
      id: ids.userB,
      tenantId: ids.tenantB,
      name: `${uniquePrefix}-user-B`,
    });
  });

  it('scopes nullable actor-domain observability rows to the active tenant', async () => {
    const now = new Date();
    const requestA = `${uniquePrefix}:access:a`;
    const requestB = `${uniquePrefix}:access:b`;
    const requestGlobal = `${uniquePrefix}:access:global`;
    await prisma.apiAccessLog.createMany({
      data: [
        {
          actorDomain: 'SYSTEM',
          tenantId: ids.tenantA,
          requestId: requestA,
          route: '/integration/observability',
          method: 'GET',
          statusCode: 200,
          duration: 1,
          startedAt: now,
          endedAt: now,
        },
        {
          actorDomain: 'SYSTEM',
          tenantId: ids.tenantB,
          requestId: requestB,
          route: '/integration/observability',
          method: 'GET',
          statusCode: 200,
          duration: 1,
          startedAt: now,
          endedAt: now,
        },
        {
          actorDomain: 'SYSTEM',
          requestId: requestGlobal,
          route: '/integration/observability',
          method: 'GET',
          statusCode: 200,
          duration: 1,
          startedAt: now,
          endedAt: now,
        },
      ],
    });

    const visible = await tenantContext.run({ tenantId: ids.tenantA }, () =>
      tenantPrisma.apiAccessLog.findMany({
        where: { requestId: { startsWith: `${uniquePrefix}:access:` } },
      }),
    );
    expect(visible.map((row) => row.requestId)).toEqual([requestA]);

    const created = await tenantContext.run({ tenantId: ids.tenantA }, () =>
      tenantPrisma.apiAccessLog.create({
        data: {
          actorDomain: 'TENANT',
          requestId: `${uniquePrefix}:access:injected`,
          route: '/integration/observability',
          method: 'POST',
          statusCode: 201,
          duration: 2,
          startedAt: now,
          endedAt: now,
        },
      }),
    );
    expect(created.tenantId).toBe(ids.tenantA);

    expect(
      (tenantPrisma as unknown as Record<string, unknown>).platformLoginLog,
    ).toBeUndefined();
  });

  it('rejects cross-tenant relations and leaves every existing association unchanged', async () => {
    await expect(
      tenantContext.run({ tenantId: ids.tenantA }, async () =>
        await tenantPrisma.user.update({
          where: { id: ids.userA },
          data: { roles: { set: [{ id: ids.roleB }] } },
        }),
      ),
    ).rejects.toThrow('关联数据不存在或不属于当前租户');
    await expect(
      tenantContext.run({ tenantId: ids.tenantA }, async () =>
        await tenantPrisma.role.update({
          where: { id: ids.roleA },
          data: { menus: { set: [{ id: ids.menuB }] } },
        }),
      ),
    ).rejects.toThrow('关联数据不存在或不属于当前租户');
    await expect(
      tenantContext.run({ tenantId: ids.tenantA }, async () =>
        await tenantPrisma.menu.update({
          where: { id: ids.menuChildA },
          data: { parentId: ids.menuB },
        }),
      ),
    ).rejects.toThrow('关联数据不存在或不属于当前租户');
    await expect(
      tenantContext.run({ tenantId: ids.tenantA }, async () =>
        await tenantPrisma.dictionaryItem.update({
          where: { id: ids.dictionaryItemA },
          data: { typeId: ids.dictionaryTypeB },
        }),
      ),
    ).rejects.toThrow('关联数据不存在或不属于当前租户');

    const [user, role, menu, dictionaryItem] = await Promise.all([
      prisma.user.findUnique({
        where: { id: ids.userA },
        include: { roles: { select: { id: true } } },
      }),
      prisma.role.findUnique({
        where: { id: ids.roleA },
        include: { menus: { select: { id: true } } },
      }),
      prisma.menu.findUnique({ where: { id: ids.menuChildA } }),
      prisma.dictionaryItem.findUnique({ where: { id: ids.dictionaryItemA } }),
    ]);
    expect(user?.roles.map((roleItem) => roleItem.id)).toEqual([ids.roleA]);
    expect(role?.menus.map((menuItem) => menuItem.id)).toEqual([ids.menuChildA]);
    expect(menu?.parentId).toBe(ids.menuParentA);
    expect(dictionaryItem?.typeId).toBe(ids.dictionaryTypeA);
  });

  it('requires an explicit platform bypass and persists its completed audit', async () => {
    expect((platformPrisma as unknown as Record<string, unknown>).user).toBeUndefined();

    const users = await platformPrisma.runWithTenantBypass(
      {
        caller: 'TenantIsolationIntegrationSpec.crossTenantRead',
        reason: 'Prove audited platform access across the two isolated test tenants',
        affectedModels: ['User'],
        correlationId: bypassCorrelationId,
      },
      (client) => client.user.findMany({
        where: { id: { in: [ids.userA, ids.userB] } },
        orderBy: { id: 'asc' },
      }),
    );
    expect(users.map((user) => user.id).sort((a, b) => a - b)).toEqual(
      [ids.userA, ids.userB].sort((a, b) => a - b),
    );

    const audit = await prisma.platformOperationLog.findFirst({
      where: { targetId: bypassCorrelationId },
    });
    expect(audit).toMatchObject({
      module: 'tenant-bypass',
      targetId: bypassCorrelationId,
      success: true,
      error: null,
    });
    expect(JSON.parse(audit?.requestBody ?? '{}')).toMatchObject({
      caller: 'TenantIsolationIntegrationSpec.crossTenantRead',
      affectedModels: ['User'],
      correlationId: bypassCorrelationId,
    });
  });
});

function canReachDatabase(connectionString: string): boolean {
  const probe = [
    "const { Client } = require('pg');",
    'const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 1000 });',
    'client.connect().then(() => client.end()).then(() => process.exit(0)).catch(() => process.exit(1));',
  ].join('');
  const result = spawnSync(process.execPath, ['-e', probe], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: connectionString },
    stdio: 'ignore',
    timeout: 3000,
  });
  return result.status === 0;
}

async function cleanupOwnRecords(prisma: PrismaService, uniquePrefix: string) {
  await prisma.apiAccessLog.deleteMany({
    where: { requestId: { startsWith: uniquePrefix } },
  });
  await prisma.platformOperationLog.deleteMany({
    where: { targetId: { startsWith: uniquePrefix } },
  });
  const tenants = await prisma.tenant.findMany({
    where: { code: { startsWith: uniquePrefix } },
    select: { id: true },
  });
  const tenantIds = tenants.map((tenant) => tenant.id);
  if (tenantIds.length === 0) return;

  await prisma.$transaction(async (transaction) => {
    await transaction.user.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.role.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.menu.updateMany({
      where: { tenantId: { in: tenantIds } },
      data: { parentId: null },
    });
    await transaction.menu.deleteMany({ where: { tenantId: { in: tenantIds } } });
    await transaction.dictionaryItem.deleteMany({
      where: { tenantId: { in: tenantIds } },
    });
    await transaction.dictionaryType.deleteMany({
      where: { tenantId: { in: tenantIds } },
    });
    await transaction.tenant.deleteMany({ where: { id: { in: tenantIds } } });
  });
}
