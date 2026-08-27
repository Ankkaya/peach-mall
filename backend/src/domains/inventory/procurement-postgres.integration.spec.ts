import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { PrismaService } from '@/infrastructure/prisma/prisma.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { TenantRelationPolicy } from '@/infrastructure/prisma/tenant-relation-policy';
import { InventoryLedgerService } from './inventory-ledger.service';
import { ProcurementService } from './procurement.service';

const databaseUrl = process.env.DATABASE_URL;
const reachable = databaseUrl ? canReachDatabase(databaseUrl) : false;
const describePostgres = databaseUrl && (reachable || process.env.CI === 'true')
  ? describe
  : describe.skip;

describePostgres('procurement and inventory lifecycle against PostgreSQL', () => {
  const prefix = `procurement_it_${randomUUID().replaceAll('-', '')}`;
  const context = new TenantContextService();
  let prisma: PrismaService;
  let service: ProcurementService;
  let tenantA: number;
  let tenantB: number;
  let userA: number;
  let supplierA: number;
  let supplierB: number;
  let skuA: number;
  let warehouseFrom: number;
  let warehouseTo: number;

  beforeAll(async () => {
    prisma = new PrismaService(context);
    await prisma.$connect();
    const tenantPrisma = new TenantPrismaService(
      prisma,
      context,
      new TenantRelationPolicy(prisma),
    );
    service = new ProcurementService(tenantPrisma, new InventoryLedgerService());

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

    const [createdUserA] = await prisma.$transaction([
      prisma.user.create({
        data: {
          tenantId: tenantA,
          username: `${prefix}_user_a`,
          password: 'integration-only',
        },
      }),
      prisma.user.create({
        data: {
          tenantId: tenantB,
          username: `${prefix}_user_b`,
          password: 'integration-only',
        },
      }),
    ]);
    userA = createdUserA.id;

    const unit = await prisma.unit.create({
      data: { tenantId: tenantA, name: `${prefix}-unit`, code: `${prefix}_unit` },
    });
    const category = await prisma.category.create({
      data: { tenantId: tenantA, name: `${prefix}-category`, code: `${prefix}_category` },
    });
    const product = await prisma.product.create({
      data: {
        tenantId: tenantA,
        name: `${prefix}-product`,
        spuCode: `${prefix}_spu`,
        categoryId: category.id,
        unitId: unit.id,
        images: [],
      },
    });
    const sku = await prisma.productSku.create({
      data: {
        tenantId: tenantA,
        productId: product.id,
        skuCode: `${prefix}_sku`,
        specs: {},
        costPrice: new Prisma.Decimal(4),
        salePrice: new Prisma.Decimal(20),
      },
    });
    skuA = sku.id;

    const [from, to, createdSupplierA, createdSupplierB] = await prisma.$transaction([
      prisma.warehouse.create({
        data: { tenantId: tenantA, name: `${prefix}-from`, code: `${prefix}_from` },
      }),
      prisma.warehouse.create({
        data: { tenantId: tenantA, name: `${prefix}-to`, code: `${prefix}_to` },
      }),
      prisma.supplier.create({
        data: { tenantId: tenantA, name: `${prefix}-supplier-a`, code: `${prefix}_supplier_a` },
      }),
      prisma.supplier.create({
        data: { tenantId: tenantB, name: `${prefix}-supplier-b`, code: `${prefix}_supplier_b` },
      }),
    ]);
    warehouseFrom = from.id;
    warehouseTo = to.id;
    supplierA = createdSupplierA.id;
    supplierB = createdSupplierB.id;
  });

  afterAll(async () => {
    if (!prisma) return;
    const tenantIds = [tenantA, tenantB].filter(Boolean);
    try {
      await prisma.adjustmentItem.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.adjustment.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.transferItem.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.transfer.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.purchaseReturnItem.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.purchaseReturn.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.purchaseReceiptItem.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.purchaseReceipt.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.purchaseItem.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.purchase.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.inventoryLog.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.inventory.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.productSku.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.product.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.supplier.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.warehouse.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.category.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.unit.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.user.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    } finally {
      await prisma.onModuleDestroy();
    }
  });

  it('reconciles receipt, return, transfer and adjustment under retries and concurrency', async () => {
    const purchase = await context.run({ tenantId: tenantA }, () => service.createPurchase({
      supplierId: supplierA,
      warehouseId: warehouseFrom,
      items: [{ skuId: skuA, quantity: 10, price: 10 }],
    }, userA));
    await context.run({ tenantId: tenantA }, () => service.approvePurchase(purchase.id));

    await expect(
      context.run({ tenantId: tenantA }, () => service.createReceipt({
        purchaseId: purchase.id,
        items: [{ skuId: skuA, quantity: 11 }],
      }, userA)),
    ).rejects.toThrow('入库数量超过采购未入库数量');
    expect(await prisma.purchaseReceipt.count({ where: { tenantId: tenantA } })).toBe(0);

    const receipt = await context.run({ tenantId: tenantA }, () => service.createReceipt({
      purchaseId: purchase.id,
      items: [{ skuId: skuA, quantity: 10 }],
    }, userA));
    const receiptResults = await Promise.allSettled([
      context.run({ tenantId: tenantA }, () => service.confirmReceipt(receipt.id, userA)),
      context.run({ tenantId: tenantA }, () => service.confirmReceipt(receipt.id, userA)),
    ]);
    expectSingleWinner(receiptResults);

    const [receivedPurchase, receivedItem, receivedInventory, receivedSku] = await Promise.all([
      prisma.purchase.findUniqueOrThrow({ where: { id: purchase.id } }),
      prisma.purchaseItem.findFirstOrThrow({ where: { tenantId: tenantA, purchaseId: purchase.id } }),
      inventoryAt(warehouseFrom),
      prisma.productSku.findUniqueOrThrow({ where: { id: skuA } }),
    ]);
    expect(receivedPurchase.status).toBe('COMPLETED');
    expect(receivedItem.received).toBe(10);
    expect(receivedInventory).toMatchObject({ quantity: 10, locked: 0, available: 10 });
    expect(receivedSku.costPrice).toEqual(new Prisma.Decimal(10));
    expect(await prisma.inventoryLog.count({
      where: { tenantId: tenantA, type: 'IN_PURCHASE', bizId: receipt.id },
    })).toBe(1);

    const purchaseReturn = await context.run({ tenantId: tenantA }, () => service.createReturn({
      receiptId: receipt.id,
      items: [{ skuId: skuA, quantity: 3 }],
    }, userA));
    await context.run({ tenantId: tenantA }, () => service.approveReturn(purchaseReturn.id));
    const returnResults = await Promise.allSettled([
      context.run({ tenantId: tenantA }, () => service.completeReturn(purchaseReturn.id, userA)),
      context.run({ tenantId: tenantA }, () => service.completeReturn(purchaseReturn.id, userA)),
    ]);
    expectSingleWinner(returnResults);
    expect(await inventoryAt(warehouseFrom)).toMatchObject({ quantity: 7, available: 7 });

    const rollbackTransfer = await context.run({ tenantId: tenantA }, () => service.createTransfer({
      fromId: warehouseFrom,
      toId: warehouseTo,
      items: [{ skuId: skuA, quantity: 8 }],
    }, userA));
    await expect(
      context.run({ tenantId: tenantA }, () => service.transferOut(rollbackTransfer.id, userA)),
    ).rejects.toThrow('库存不足');
    const rolledBack = await prisma.transfer.findUniqueOrThrow({ where: { id: rollbackTransfer.id } });
    expect(rolledBack.status).toBe('PENDING');
    expect(await inventoryAt(warehouseFrom)).toMatchObject({ quantity: 7, available: 7 });
    expect(await prisma.inventoryLog.count({
      where: { tenantId: tenantA, bizType: 'TRANSFER', bizId: rollbackTransfer.id },
    })).toBe(0);

    const transfer = await context.run({ tenantId: tenantA }, () => service.createTransfer({
      fromId: warehouseFrom,
      toId: warehouseTo,
      items: [{ skuId: skuA, quantity: 4 }],
    }, userA));
    const transferOutResults = await Promise.allSettled([
      context.run({ tenantId: tenantA }, () => service.transferOut(transfer.id, userA)),
      context.run({ tenantId: tenantA }, () => service.transferOut(transfer.id, userA)),
    ]);
    expectSingleWinner(transferOutResults);
    const transferInResults = await Promise.allSettled([
      context.run({ tenantId: tenantA }, () => service.transferIn(transfer.id, userA)),
      context.run({ tenantId: tenantA }, () => service.transferIn(transfer.id, userA)),
    ]);
    expectSingleWinner(transferInResults);
    expect(await inventoryAt(warehouseFrom)).toMatchObject({ quantity: 3, available: 3 });
    expect(await inventoryAt(warehouseTo)).toMatchObject({ quantity: 4, available: 4 });

    const adjustment = await context.run({ tenantId: tenantA }, () => service.createAdjustment({
      warehouseId: warehouseFrom,
      items: [{ skuId: skuA, actualQty: 5 }],
    }, userA));
    await context.run({ tenantId: tenantA }, () => service.approveAdjustment(adjustment.id));
    const adjustmentResults = await Promise.allSettled([
      context.run({ tenantId: tenantA }, () => service.completeAdjustment(adjustment.id, userA)),
      context.run({ tenantId: tenantA }, () => service.completeAdjustment(adjustment.id, userA)),
    ]);
    expectSingleWinner(adjustmentResults);

    const [source, target, logs, storedAdjustment] = await Promise.all([
      inventoryAt(warehouseFrom),
      inventoryAt(warehouseTo),
      prisma.inventoryLog.findMany({
        where: { tenantId: tenantA, skuId: skuA },
        orderBy: { id: 'asc' },
      }),
      prisma.adjustment.findUniqueOrThrow({
        where: { id: adjustment.id },
        include: { items: true },
      }),
    ]);
    expect(source).toMatchObject({ quantity: 5, locked: 0, available: 5 });
    expect(target).toMatchObject({ quantity: 4, locked: 0, available: 4 });
    expect(source.quantity + target.quantity).toBe(9);
    expect(logs.map((log) => [log.type, log.quantity])).toEqual([
      ['IN_PURCHASE', 10],
      ['OUT_PURCHASE_RETURN', -3],
      ['OUT_TRANSFER', -4],
      ['IN_TRANSFER', 4],
      ['IN_ADJUST', 2],
    ]);
    expect(logs.reduce((sum, log) => sum + log.quantity, 0)).toBe(9);
    expect(storedAdjustment).toMatchObject({ status: 'COMPLETED' });
    expect(storedAdjustment.items[0]).toMatchObject({ bookQty: 3, actualQty: 5, diffQty: 2 });
  });

  it('rejects cross-tenant master-data links and hides tenant A inventory', async () => {
    await expect(
      context.run({ tenantId: tenantA }, () => service.createPurchase({
        supplierId: supplierB,
        warehouseId: warehouseFrom,
        items: [{ skuId: skuA, quantity: 1, price: 1 }],
      }, userA)),
    ).rejects.toThrow('关联数据不存在或不属于当前租户');

    const visibleA = await context.run({ tenantId: tenantA }, () => service.listInventories({}));
    const visibleB = await context.run({ tenantId: tenantB }, () => service.listInventories({}));
    expect(visibleA.total).toBe(2);
    expect(visibleB).toMatchObject({ total: 0, list: [] });
  });

  function inventoryAt(warehouseId: number) {
    return prisma.inventory.findFirstOrThrow({
      where: { tenantId: tenantA, skuId: skuA, warehouseId },
    });
  }
});

function expectSingleWinner(results: PromiseSettledResult<unknown>[]): void {
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
}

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
