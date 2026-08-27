import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';
import { PrismaService } from '@/infrastructure/prisma/prisma.service';
import { SaasPlansService } from './saas-plans.service';
import { TenantBootstrapService } from './tenant-bootstrap.service';

const databaseUrl = process.env.DATABASE_URL;
const reachable = databaseUrl ? canReachDatabase(databaseUrl) : false;
const describePostgres = databaseUrl && (reachable || process.env.CI === 'true')
  ? describe
  : describe.skip;

describePostgres('tenant bootstrap defaults against PostgreSQL', () => {
  const suffix = randomUUID().replaceAll('-', '');
  let prisma: PrismaService;
  let service: TenantBootstrapService;
  let plans: SaasPlansService;
  let tenantId: number | undefined;
  let planId: number | undefined;
  let menuIds: number[] = [];
  let auditFloor = 0;

  beforeAll(async () => {
    prisma = new PrismaService(new TenantContextService());
    await prisma.$connect();
    const platformPrisma = new PlatformPrismaService(prisma);
    service = new TenantBootstrapService(platformPrisma);
    plans = new SaasPlansService(platformPrisma);

    auditFloor = (await prisma.platformOperationLog.aggregate({
      _max: { id: true },
    }))._max.id ?? 0;

    const parent = await prisma.systemMenu.create({
      data: {
        code: `bootstrap:${suffix}:parent`,
        name: 'Bootstrap parent',
        defaultGranted: false,
      },
    });
    const grantedChild = await prisma.systemMenu.create({
      data: {
        code: `bootstrap:${suffix}:granted`,
        name: 'Bootstrap granted child',
        permission: `bootstrap:${suffix}:read`,
        parentId: parent.id,
        defaultGranted: true,
      },
    });
    const disabledChild = await prisma.systemMenu.create({
      data: {
        code: `bootstrap:${suffix}:disabled`,
        name: 'Bootstrap disabled child',
        permission: `bootstrap:${suffix}:disabled`,
        parentId: parent.id,
        defaultGranted: true,
        isEnabled: false,
      },
    });
    menuIds = [parent.id, grantedChild.id, disabledChild.id];
    const plan = await plans.create({
      name: `Bootstrap acceptance ${suffix}`,
      code: `bootstrap_${suffix}`,
      durationDays: 30,
      menuIds: [grantedChild.id],
    });
    planId = plan.id;
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      if (tenantId) {
        await prisma.tenant.update({
          where: { id: tenantId },
          data: { ownerUserId: null },
        });
        await prisma.tenantSubscription.deleteMany({ where: { tenantId } });
        await prisma.roleMenuGrant.deleteMany({ where: { tenantId } });
        await prisma.tenantMenuGrant.deleteMany({ where: { tenantId } });
        await prisma.dictionaryItem.deleteMany({ where: { tenantId } });
        await prisma.dictionaryType.deleteMany({ where: { tenantId } });
        await prisma.systemSetting.deleteMany({ where: { tenantId } });
        await prisma.warehouse.deleteMany({ where: { tenantId } });
        await prisma.user.deleteMany({ where: { tenantId } });
        await prisma.role.deleteMany({ where: { tenantId } });
        await prisma.tenant.delete({ where: { id: tenantId } });
      }
      if (planId) {
        await prisma.saasPlan.delete({ where: { id: planId } });
      }
      if (menuIds.length > 0) {
        await prisma.systemMenu.deleteMany({
          where: { id: { in: menuIds.filter((id) => id !== menuIds[0]) } },
        });
        await prisma.systemMenu.delete({ where: { id: menuIds[0] } });
      }
      await prisma.platformOperationLog.deleteMany({
        where: {
          id: { gt: auditFloor },
          source: 'TenantBootstrapService.createTenant',
        },
      });
    } finally {
      await prisma.onModuleDestroy();
    }
  });

  it('creates the initial roles, menu ceiling, warehouse and mall settings atomically', async () => {
    const expectedMenuIds = [menuIds[0], menuIds[1]].sort((a, b) => a - b);

    const created = await service.createTenant({
      name: `Bootstrap tenant ${suffix}`,
      planId: planId!,
      adminUsername: `admin_${suffix}`,
      adminPassword: 'acceptance-secret',
      adminName: 'Bootstrap Admin',
      adminEmail: `admin_${suffix}@example.test`,
    });
    if (!created) throw new Error('租户开通未返回结果');
    tenantId = created.id;

    const tenant = await prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      include: {
        subscription: true,
        users: { include: { roles: true } },
        roles: true,
        menuGrants: { orderBy: { systemMenuId: 'asc' } },
        warehouses: true,
        systemSettings: { orderBy: { key: 'asc' } },
        dictionaryTypes: { include: { items: true }, orderBy: { code: 'asc' } },
      },
    });

    expect(tenant.code).toMatch(/^tenant_[a-f0-9]{8}$/);
    expect(tenant.subscription).toMatchObject({ planId, status: 'ACTIVE' });
    expect(tenant.subscription?.expiresAt?.getTime()).toBe(
      tenant.subscription!.startsAt.getTime() + 30 * 24 * 60 * 60 * 1000,
    );
    expect(tenant.roles.map((role) => role.code).sort()).toEqual(['admin', 'user']);

    const owner = tenant.users.find((user) => user.id === tenant.ownerUserId);
    expect(owner).toMatchObject({
      username: `admin_${suffix}`,
      name: 'Bootstrap Admin',
      email: `admin_${suffix}@example.test`,
      isEnabled: true,
    });
    expect(owner?.roles.map((role) => role.code)).toEqual(['admin']);
    expect(await bcrypt.compare('acceptance-secret', owner!.password)).toBe(true);

    expect(tenant.menuGrants.map((grant) => grant.systemMenuId)).toEqual(
      expectedMenuIds,
    );
    expect(tenant.menuGrants.some((grant) => grant.systemMenuId === menuIds[0])).toBe(true);
    expect(tenant.menuGrants.some((grant) => grant.systemMenuId === menuIds[1])).toBe(true);
    expect(tenant.menuGrants.some((grant) => grant.systemMenuId === menuIds[2])).toBe(false);

    expect(tenant.warehouses).toEqual([
      expect.objectContaining({
        code: 'DEFAULT',
        name: '默认仓库',
        isDefault: true,
        isEnabled: true,
      }),
    ]);
    expect(tenant.systemSettings).toEqual([
      expect.objectContaining({
        key: 'mini-program.auth',
        value: { wechatAppId: '', wechatAppSecret: '' },
      }),
      expect.objectContaining({
        key: 'wechat.pay',
        value: expect.objectContaining({
          mchId: '',
          apiV3Key: '',
          privateKey: '',
        }),
      }),
    ]);
    expect(tenant.dictionaryTypes.map((type) => ({
      code: type.code,
      values: type.items.map((item) => item.value).sort(),
    }))).toEqual([
      { code: 'boolean_flag', values: ['false', 'true'] },
      { code: 'common_status', values: ['disabled', 'enabled'] },
    ]);

    const audit = await prisma.platformOperationLog.findFirst({
      where: {
        id: { gt: auditFloor },
        source: 'TenantBootstrapService.createTenant',
      },
      orderBy: { id: 'desc' },
    });
    expect(audit).toMatchObject({
      semanticAction: 'TENANT_BYPASS',
      success: true,
    });
  });
});

function canReachDatabase(connectionString: string): boolean {
  const probe = [
    "const { Client } = require('pg');",
    'const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 1000 });',
    'client.connect().then(() => client.end()).then(() => process.exit(0)).catch(() => process.exit(1));',
  ].join('');
  return spawnSync(process.execPath, ['-e', probe], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: connectionString },
    stdio: 'ignore',
    timeout: 3000,
  }).status === 0;
}
