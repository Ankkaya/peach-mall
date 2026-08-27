import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TENANT_RELATION_POLICY_MODELS } from './tenant-relation-policy';
import { TENANT_SCOPED_MODELS } from './tenant-prisma.extension';

const MODELS = [
  'CustomerAddress', 'Cart', 'Favorite', 'BrowseHistory', 'Review',
  'ProductReviewStat', 'Coupon', 'CouponExchangeCode', 'CouponReceive',
  'BalanceAccount', 'BalanceLog', 'BalanceRechargeOrder',
  'MallRechargePackage', 'MallRechargeActivity', 'MallRechargePackageActivity',
] as const;

describe('marketing tenant schema', () => {
  const schema = readFileSync(join(process.cwd(), 'prisma/schema.prisma'), 'utf8');
  const migration = [
    readFileSync(join(process.cwd(), 'prisma/migrations/20260827011204_add_mall_marketing/migration.sql'), 'utf8'),
    readFileSync(join(process.cwd(), 'prisma/migrations/20260827012037_mall_source_field/migration.sql'), 'utf8'),
    readFileSync(join(process.cwd(), 'prisma/migrations/20260827013000_balance_callbacks_and_coupon_limits/migration.sql'), 'utf8'),
    readFileSync(join(process.cwd(), 'prisma/migrations/20260827015000_harden_mall_stage4/migration.sql'), 'utf8'),
    readFileSync(join(process.cwd(), 'prisma/migrations/20260827170000_restore_recharge_package_activities/migration.sql'), 'utf8'),
  ].join('\n');

  it.each(MODELS)('%s is directly tenant-owned and guarded', (model) => {
    const block = schema.match(new RegExp(`model\\s+${model}\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1] ?? '';
    expect(block).toMatch(/tenantId\s+Int\b/);
    expect(block).toContain('@@unique([tenantId, id])');
    expect(block).toContain('@@index([tenantId');
    expect(TENANT_SCOPED_MODELS).toContain(model);
    expect(TENANT_RELATION_POLICY_MODELS).toContain(model);
    expect(migration).toContain(`CREATE TABLE "${model}"`);
  });

  it('uses tenant-composite relations for customer data and marketing counters', () => {
    for (const relation of [
      'CustomerAddress_tenantId_customerId_fkey',
      'Cart_tenantId_skuId_fkey',
      'Review_tenantId_orderItemId_fkey',
      'CouponExchangeCode_tenantId_couponId_fkey',
      'CouponReceive_tenantId_orderId_fkey',
      'BalanceLog_tenantId_accountId_fkey',
      'BalanceRechargeOrder_tenantId_accountId_fkey',
      'MallRechargePackageActivity_tenantId_packageId_fkey',
      'MallRechargePackageActivity_tenantId_activityId_fkey',
    ]) expect(migration).toMatch(new RegExp(`${relation}[\\s\\S]*?FOREIGN KEY \\(\\"tenantId\\"`));
  });

  it('preserves legacy recharge package fields and package-activity membership', () => {
    expect(schema).toMatch(/model MallRechargePackage[\s\S]*?tag\s+String\?[\s\S]*?description\s+String\?[\s\S]*?activities\s+MallRechargePackageActivity\[\]/);
    expect(schema).toMatch(/model MallRechargeActivity[\s\S]*?firstRechargeOnly\s+Boolean[\s\S]*?packages\s+MallRechargePackageActivity\[\]/);
    expect(schema).toMatch(/model MallRechargePackageActivity[\s\S]*?@@unique\(\[tenantId, packageId, activityId\]\)/);
  });

  it('keeps coupon and balance idempotency keys tenant-local', () => {
    expect(schema).toContain('@@unique([tenantId, operationKey])');
    expect(schema).toMatch(/callbackToken\s+String\s+@unique/);
    expect(migration).toContain('BalanceLog_tenantId_operationKey_key');
    expect(migration).toContain('BalanceRechargeOrder_callbackToken_key');
    expect(migration).toContain('CREATE INDEX "BalanceRechargeOrder_tenantId_idx"');
  });
});
