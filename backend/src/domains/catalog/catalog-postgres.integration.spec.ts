import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { MallService } from '@/applications/mall/mall.service';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { PrismaService } from '@/infrastructure/prisma/prisma.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { TenantRelationPolicy } from '@/infrastructure/prisma/tenant-relation-policy';
import { CatalogService } from './catalog.service';

const databaseUrl = process.env.DATABASE_URL;
const reachable = databaseUrl ? canReachDatabase(databaseUrl) : false;
const describePostgres = databaseUrl && (reachable || process.env.CI === 'true')
  ? describe
  : describe.skip;

describePostgres('catalog double-tenant lifecycle against PostgreSQL', () => {
  const prefix = `catalog_it_${randomUUID().replaceAll('-', '')}`;
  const context = new TenantContextService();
  let prisma: PrismaService;
  let catalog: CatalogService;
  let mall: MallService;
  let tenantA: number;
  let tenantB: number;
  let unitA: number;
  let unitB: number;
  let categoryA: number;
  let categoryB: number;
  let brandA: number;
  let brandB: number;
  let warehouseA: number;
  let supplierA: number;
  let customerA: number;
  let productA: number;
  let productB: number;

  beforeAll(async () => {
    prisma = new PrismaService(context);
    await prisma.$connect();
    const tenantPrisma = new TenantPrismaService(
      prisma,
      context,
      new TenantRelationPolicy(prisma),
    );
    catalog = new CatalogService(tenantPrisma);
    mall = new MallService(tenantPrisma, new JwtService(), {} as any);
    const [createdTenantA, createdTenantB] = await prisma.$transaction([
      prisma.tenant.create({
        data: { name: `${prefix}-tenant-a`, code: `${prefix}_tenant_a` },
      }),
      prisma.tenant.create({
        data: { name: `${prefix}-tenant-b`, code: `${prefix}_tenant_b` },
      }),
    ]);
    tenantA = createdTenantA.id;
    tenantB = createdTenantB.id;
  });

  afterAll(async () => {
    if (!prisma) return;
    const tenantIds = [tenantA, tenantB].filter(Boolean);
    try {
      await prisma.productSkuMallInfo.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.productMallStat.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.productMallInfo.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.productSku.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.product.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.customer.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.supplier.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.warehouse.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.brand.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.category.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.unit.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    } finally {
      await prisma.onModuleDestroy();
    }
  });

  it('allows equal natural keys per tenant and exposes only each tenant mall catalog', async () => {
    const masterA = await context.run({ tenantId: tenantA }, async () => ({
      unit: await catalog.createUnit({ name: '件', code: 'EA' }),
      category: await catalog.createCategory({ name: '水果', code: 'FRUIT' }),
      brand: await catalog.createBrand({ name: '同名品牌' }),
      warehouse: await catalog.createWarehouse({ name: '默认仓', code: 'MAIN' }),
      supplier: await catalog.createSupplier({ name: '同名供应商', code: 'SUPPLIER' }),
      customer: await catalog.createCustomer({
        name: '同名客户',
        code: 'CUSTOMER',
        phone: '13800000000',
      }),
    }));
    const masterB = await context.run({ tenantId: tenantB }, async () => ({
      unit: await catalog.createUnit({ name: '件', code: 'EA' }),
      category: await catalog.createCategory({ name: '水果', code: 'FRUIT' }),
      brand: await catalog.createBrand({ name: '同名品牌' }),
      warehouse: await catalog.createWarehouse({ name: '默认仓', code: 'MAIN' }),
      supplier: await catalog.createSupplier({ name: '同名供应商', code: 'SUPPLIER' }),
      customer: await catalog.createCustomer({
        name: '同名客户',
        code: 'CUSTOMER',
        phone: '13800000000',
      }),
    }));
    unitA = masterA.unit.id;
    unitB = masterB.unit.id;
    categoryA = masterA.category.id;
    categoryB = masterB.category.id;
    brandA = masterA.brand.id;
    brandB = masterB.brand.id;
    warehouseA = masterA.warehouse.id;
    supplierA = masterA.supplier.id;
    customerA = masterA.customer.id;

    const createdProductA = await context.run({ tenantId: tenantA }, () => catalog.createProduct({
      name: '租户 A 苹果',
      spuCode: 'APPLE',
      categoryId: categoryA,
      brandId: brandA,
      unitId: unitA,
      mallEnabled: true,
      skus: [{ skuCode: 'APPLE-001', specs: { size: 'M' }, costPrice: 5, salePrice: 10 }],
    }));
    const createdProductB = await context.run({ tenantId: tenantB }, () => catalog.createProduct({
      name: '租户 B 苹果',
      spuCode: 'APPLE',
      categoryId: categoryB,
      brandId: brandB,
      unitId: unitB,
      mallEnabled: true,
      skus: [{ skuCode: 'APPLE-001', specs: { size: 'M' }, costPrice: 6, salePrice: 12 }],
    }));
    productA = createdProductA.id;
    productB = createdProductB.id;

    const updatedA = await context.run({ tenantId: tenantA }, async () => {
      await catalog.updateProduct(productA, {
        name: '租户 A 精品苹果',
        skus: [{ skuCode: 'APPLE-NEW', specs: { size: 'L' }, costPrice: 6, salePrice: 11 }],
      });
      return catalog.updateProductMall(productA, {
        name: '商城精品苹果',
        isHot: true,
        hotSort: 1,
      });
    });
    expect(updatedA).toMatchObject({
      name: '租户 A 精品苹果',
      mallInfo: { name: '商城精品苹果', isHot: true },
    });
    expect(updatedA.skus).toHaveLength(1);
    expect(updatedA.skus[0].skuCode).toBe('APPLE-NEW');

    const [mallProductsA, mallProductsB, mallCategoriesA, mallCategoriesB] = await Promise.all([
      context.run({ tenantId: tenantA }, () => mall.products()),
      context.run({ tenantId: tenantB }, () => mall.products()),
      context.run({ tenantId: tenantA }, () => mall.categories()),
      context.run({ tenantId: tenantB }, () => mall.categories()),
    ]);
    expect(mallProductsA).toHaveLength(1);
    expect(mallProductsA[0]).toMatchObject({
      id: productA,
      name: '租户 A 精品苹果',
      mallInfo: { name: '商城精品苹果' },
    });
    expect(mallProductsA[0].skus.map((sku) => sku.skuCode)).toEqual(['APPLE-NEW']);
    expect(mallProductsB).toHaveLength(1);
    expect(mallProductsB[0]).toMatchObject({ id: productB, name: '租户 B 苹果' });
    expect(mallCategoriesA.map((item) => item.id)).toEqual([categoryA]);
    expect(mallCategoriesB.map((item) => item.id)).toEqual([categoryB]);
  });

  it('rejects cross-tenant reads, updates, parents and product relations', async () => {
    await expect(
      context.run({ tenantId: tenantB }, () => catalog.getProduct(productA)),
    ).rejects.toThrow('商品不存在');
    await expect(
      context.run({ tenantId: tenantB }, () => catalog.updateProduct(productA, {
        name: '越权修改',
      })),
    ).rejects.toThrow('商品不存在');
    await expect(
      context.run({ tenantId: tenantA }, () => catalog.createCategory({
        name: '跨租户子分类',
        code: 'CROSS_CHILD',
        parentId: categoryB,
      })),
    ).rejects.toThrow('数据不存在');

    const before = await prisma.product.count({ where: { tenantId: tenantA } });
    await expect(
      context.run({ tenantId: tenantA }, () => catalog.createProduct({
        name: '跨租户关联商品',
        spuCode: 'CROSS_PRODUCT',
        categoryId: categoryB,
        brandId: brandA,
        unitId: unitA,
        skus: [{ skuCode: 'CROSS-SKU', specs: {}, costPrice: 1, salePrice: 2 }],
      })),
    ).rejects.toThrow('关联数据不存在或不属于当前租户');
    expect(await prisma.product.count({ where: { tenantId: tenantA } })).toBe(before);

    await expect(
      context.run({ tenantId: tenantB }, () => catalog.updateWarehouse(
        warehouseA,
        { name: '越权仓库' },
      )),
    ).rejects.toThrow('数据不存在');
    await expect(
      context.run({ tenantId: tenantB }, () => catalog.updateSupplier(
        supplierA,
        { name: '越权供应商' },
      )),
    ).rejects.toThrow('数据不存在');
    await expect(
      context.run({ tenantId: tenantB }, () => catalog.updateCustomer(
        customerA,
        { name: '越权客户' },
      )),
    ).rejects.toThrow('数据不存在');
    await expect(
      context.run({ tenantId: tenantB }, () => mall.product(productA)),
    ).resolves.toBeNull();

    const [productsA, productsB, customersA, customersB] = await Promise.all([
      context.run({ tenantId: tenantA }, () => catalog.listProducts({})),
      context.run({ tenantId: tenantB }, () => catalog.listProducts({})),
      context.run({ tenantId: tenantA }, () => catalog.listCustomers({})),
      context.run({ tenantId: tenantB }, () => catalog.listCustomers({})),
    ]);
    expect(productsA.list.map((item) => item.id)).toEqual([productA]);
    expect(productsB.list.map((item) => item.id)).toEqual([productB]);
    expect(customersA.total).toBe(1);
    expect(customersB.total).toBe(1);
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
