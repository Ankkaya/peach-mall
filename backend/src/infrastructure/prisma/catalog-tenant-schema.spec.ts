import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TENANT_SCOPED_MODELS } from './tenant-prisma.extension';
import { TENANT_RELATION_POLICY_MODELS } from './tenant-relation-policy';

const CATALOG_MODELS = [
  'Unit', 'Category', 'Brand', 'Product', 'ProductSku', 'ProductMallInfo',
  'ProductMallStat', 'ProductSkuMallInfo', 'Warehouse', 'Supplier',
  'Customer', 'Banner', 'MallHotSearchKeyword',
] as const;

describe('catalog tenant schema', () => {
  const schema = readFileSync(join(process.cwd(), 'prisma/schema.prisma'), 'utf8');
  const migration = readFileSync(join(process.cwd(), 'prisma/migrations/20260826030000_add_mall_catalog_master_data/migration.sql'), 'utf8');

  it.each(CATALOG_MODELS)('%s is directly tenant-owned and guarded', (model) => {
    const block = schema.match(new RegExp(`model\\s+${model}\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1];
    expect(block).toBeDefined();
    expect(block).toMatch(/tenantId\s+Int\b/);
    expect(block).toContain('@@unique([tenantId, id])');
    expect(block).toContain('@@index([tenantId])');
    expect(TENANT_SCOPED_MODELS).toContain(model);
    expect(TENANT_RELATION_POLICY_MODELS).toContain(model);
    expect(migration).toContain(`CREATE TABLE "${model}"`);
  });

  it('uses tenant-local natural keys and database-enforced composite relations', () => {
    for (const index of [
      'Unit_tenantId_code_key', 'Category_tenantId_code_key',
      'Product_tenantId_spuCode_key', 'ProductSku_tenantId_skuCode_key',
      'Warehouse_tenantId_code_key', 'Supplier_tenantId_code_key',
      'Customer_tenantId_code_key', 'MallHotSearchKeyword_tenantId_keyword_key',
    ]) expect(migration).toContain(`CREATE UNIQUE INDEX "${index}"`);

    for (const relation of [
      'Category_parent_fkey', 'Product_category_fkey', 'Product_brand_fkey',
      'Product_unit_fkey', 'ProductSku_product_fkey',
      'ProductMallInfo_product_fkey', 'ProductMallStat_product_fkey',
      'ProductSkuMallInfo_sku_fkey',
    ]) expect(migration).toMatch(new RegExp(`${relation}[\\s\\S]*?FOREIGN KEY \\(\\"tenantId\\"`));
  });

  it('keeps Customer separate from the management User identity', () => {
    const block = schema.match(/model\s+Customer\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(block).toContain('passwordHash');
    expect(block).toContain('wechatOpenId');
    expect(block).not.toMatch(/\buserId\b/);
    expect(block).not.toMatch(/\buser\s+User/);
  });
});
