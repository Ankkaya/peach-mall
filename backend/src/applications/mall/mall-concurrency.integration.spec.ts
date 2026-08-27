import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { PrismaService } from '@/infrastructure/prisma/prisma.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { TenantRelationPolicy } from '@/infrastructure/prisma/tenant-relation-policy';
import { MallService } from './mall.service';

const databaseUrl = process.env.DATABASE_URL;
const reachable = databaseUrl ? canReachDatabase(databaseUrl) : false;
const describePostgres = databaseUrl && (reachable || process.env.CI === 'true') ? describe : describe.skip;

describePostgres('mall concurrency against PostgreSQL', () => {
  const prefix = `mall_concurrency_${randomUUID().replaceAll('-', '')}`;
  const context = new TenantContextService();
  let prisma: PrismaService;
  let tenantPrisma: TenantPrismaService;
  let service: MallService;
  let tenantId: number;
  let customerId: number;
  let accountId: number;

  beforeAll(async () => {
    prisma = new PrismaService(context);
    await prisma.$connect();
    tenantPrisma = new TenantPrismaService(prisma, context, new TenantRelationPolicy(prisma));
    const tenant = await prisma.tenant.create({ data: { name: prefix, code: prefix } });
    tenantId = tenant.id;
    const customer = await prisma.customer.create({
      data: { tenantId, name: '并发客户', code: `${prefix}_customer`, isEnabled: true },
    });
    customerId = customer.id;
    const account = await prisma.balanceAccount.create({ data: { tenantId, customerId } });
    accountId = account.id;
    service = new MallService(
      tenantPrisma,
      { sign: jest.fn(), verify: jest.fn() } as any,
      {} as any,
      undefined,
    );
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.balanceLog.deleteMany({ where: { tenantId } });
    await prisma.balanceRechargeOrder.deleteMany({ where: { tenantId } });
    await prisma.balanceAccount.deleteMany({ where: { tenantId } });
    await prisma.couponReceive.deleteMany({ where: { tenantId } });
    await prisma.couponExchangeCode.deleteMany({ where: { tenantId } });
    await prisma.coupon.deleteMany({ where: { tenantId } });
    await prisma.customer.deleteMany({ where: { tenantId } });
    await prisma.tenant.delete({ where: { id: tenantId } });
    await prisma.onModuleDestroy();
  });

  it('allows exactly one winner when two requests claim the final coupon', async () => {
    const now = Date.now();
    const coupon = await prisma.coupon.create({
      data: {
        tenantId,
        name: '最后一张券',
        code: `${prefix}_coupon`,
        type: 'CASH',
        thresholdAmount: new Prisma.Decimal(0),
        discountAmount: new Prisma.Decimal(5),
        totalCount: 1,
        perLimit: 1,
        startTime: new Date(now - 60_000),
        endTime: new Date(now + 60_000),
      },
    });
    const claim = () => context.run({ tenantId }, async () => service.claimCoupon(customerId, coupon.id));
    const results = await Promise.allSettled([claim(), claim()]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const [stored, receives] = await Promise.all([
      prisma.coupon.findUniqueOrThrow({ where: { id: coupon.id } }),
      prisma.couponReceive.count({ where: { tenantId, couponId: coupon.id, customerId } }),
    ]);
    expect(stored.receivedCount).toBe(1);
    expect(receives).toBe(1);
  });

  it('credits one recharge ledger entry under simultaneous callback replay', async () => {
    const token = randomBytes(24).toString('hex');
    await prisma.balanceRechargeOrder.create({
      data: {
        tenantId,
        rechargeNo: `${prefix}_recharge`,
        callbackToken: token,
        accountId,
        customerId,
        amount: new Prisma.Decimal(100),
        bonusAmount: new Prisma.Decimal(10),
        method: 'WECHAT',
      },
    });
    const complete = () => context.run({ tenantId }, async () => service.completeRechargeByToken(token, 'WX-CONCURRENT'));
    const results = await Promise.allSettled([complete(), complete()]);
    const rejected = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (rejected.length) throw rejected[0].reason;
    expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
    const [account, logs] = await Promise.all([
      prisma.balanceAccount.findUniqueOrThrow({ where: { id: accountId } }),
      prisma.balanceLog.findMany({ where: { tenantId, customerId, type: 'RECHARGE' } }),
    ]);
    expect(account.availableBalance).toEqual(new Prisma.Decimal(110));
    expect(account.totalRecharged).toEqual(new Prisma.Decimal(100));
    expect(logs).toHaveLength(1);
    expect(logs[0].changeAmount).toEqual(new Prisma.Decimal(110));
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
