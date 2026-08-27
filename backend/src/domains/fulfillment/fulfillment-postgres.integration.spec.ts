import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { InventoryLedgerService } from '@/domains/inventory/inventory-ledger.service';
import { PrismaService } from '@/infrastructure/prisma/prisma.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { TenantRelationPolicy } from '@/infrastructure/prisma/tenant-relation-policy';
import { FulfillmentService } from './fulfillment.service';

const databaseUrl = process.env.DATABASE_URL;
const reachable = databaseUrl ? canReachDatabase(databaseUrl) : false;
const describePostgres = databaseUrl && (reachable || process.env.CI === 'true')
  ? describe
  : describe.skip;

describePostgres('fulfillment lifecycle against PostgreSQL', () => {
  const prefix = `fulfillment_it_${randomUUID().replaceAll('-', '')}`;
  const context = new TenantContextService();
  let prisma: PrismaService;
  let service: FulfillmentService;
  let tenantA: number;
  let tenantB: number;
  let userA: number;
  let customerA: number;
  let skuA: number;
  let warehouseA: number;
  let orderId: number;
  let paymentId: number;

  beforeAll(async () => {
    prisma = new PrismaService(context);
    await prisma.$connect();
    const tenantPrisma = new TenantPrismaService(
      prisma,
      context,
      new TenantRelationPolicy(prisma),
    );
    service = new FulfillmentService(
      tenantPrisma,
      new InventoryLedgerService(),
    );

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
        costPrice: new Prisma.Decimal(5),
        salePrice: new Prisma.Decimal(25),
      },
    });
    skuA = sku.id;
    const warehouse = await prisma.warehouse.create({
      data: { tenantId: tenantA, name: `${prefix}-warehouse`, code: `${prefix}_warehouse` },
    });
    warehouseA = warehouse.id;
    const customer = await prisma.customer.create({
      data: { tenantId: tenantA, name: `${prefix}-customer`, code: `${prefix}_customer` },
    });
    customerA = customer.id;
    await prisma.$transaction([
      prisma.inventory.create({
        data: {
          tenantId: tenantA,
          skuId: skuA,
          warehouseId: warehouseA,
          quantity: 10,
          available: 10,
        },
      }),
      prisma.balanceAccount.create({
        data: {
          tenantId: tenantA,
          customerId: customerA,
          availableBalance: new Prisma.Decimal(100),
          totalRecharged: new Prisma.Decimal(100),
        },
      }),
    ]);
  });

  afterAll(async () => {
    if (!prisma) return;
    const tenantIds = [tenantA, tenantB].filter(Boolean);
    try {
      await prisma.printerConfig.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.printer.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.printTemplate.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.balanceLog.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.paymentRefund.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.payment.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.saleReturnItem.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.saleReturn.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.shipmentItem.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.shipment.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.orderItem.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.order.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.inventoryLog.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.inventory.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.balanceAccount.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.productSku.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.product.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.customer.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.warehouse.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.category.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.unit.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.user.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    } finally {
      await prisma.onModuleDestroy();
    }
  });

  it('rolls the checkout transaction back when reservation stock is insufficient', async () => {
    await expect(
      context.run({ tenantId: tenantA }, () => service.createMallOrder({
        customerId: customerA,
        items: [{ skuId: skuA, warehouseId: warehouseA, quantity: 11, price: 25 }],
      })),
    ).rejects.toThrow('可用库存不足');

    const [orders, inventory] = await Promise.all([
      prisma.order.count({ where: { tenantId: tenantA } }),
      prisma.inventory.findFirstOrThrow({
        where: { tenantId: tenantA, skuId: skuA, warehouseId: warehouseA },
      }),
    ]);
    expect(orders).toBe(0);
    expect(inventory).toMatchObject({ quantity: 10, locked: 0, available: 10 });
  });

  it('reconciles order, balance and stock through payment, shipment, return and refund', async () => {
    const order = await context.run({ tenantId: tenantA }, () => service.createMallOrder({
      customerId: customerA,
      items: [{ skuId: skuA, warehouseId: warehouseA, quantity: 4, price: 25 }],
    }));
    orderId = order.id;
    const orderItem = await prisma.orderItem.findFirstOrThrow({
      where: { tenantId: tenantA, orderId },
    });

    await expectInventory({ quantity: 10, locked: 4, available: 6 });

    const firstPayment = await context.run({ tenantId: tenantA }, () =>
      service.payMallOrderWithBalance(orderId, customerA),
    );
    const replayedPayment = await context.run({ tenantId: tenantA }, () =>
      service.payMallOrderWithBalance(orderId, customerA),
    );
    paymentId = firstPayment.id;
    expect(replayedPayment.id).toBe(paymentId);
    expect(await prisma.payment.count({ where: { tenantId: tenantA, orderId } })).toBe(1);
    expect(await prisma.balanceLog.count({
      where: { tenantId: tenantA, operationKey: `mall-order-pay:${orderId}` },
    })).toBe(1);

    const shipment = await context.run({ tenantId: tenantA }, () => service.createShipment({
      orderId,
      warehouseId: warehouseA,
      items: [{ orderItemId: orderItem.id, quantity: 4 }],
    }, userA));
    const shipResults = await Promise.allSettled([
      context.run({ tenantId: tenantA }, () => service.ship(shipment.id, userA)),
      context.run({ tenantId: tenantA }, () => service.ship(shipment.id, userA)),
    ]);
    expect(shipResults.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(shipResults.filter((result) => result.status === 'rejected')).toHaveLength(1);
    await expectInventory({ quantity: 6, locked: 0, available: 6 });
    expect(await prisma.inventoryLog.count({
      where: { tenantId: tenantA, type: 'OUT_SALE', bizId: shipment.id },
    })).toBe(1);

    await context.run({ tenantId: tenantA }, () => service.receiveShipment(shipment.id));
    await expect(
      context.run({ tenantId: tenantA }, () => service.receiveShipment(shipment.id)),
    ).rejects.toThrow('只有已发货单可以确认收货');

    const shipmentItem = await prisma.shipmentItem.findFirstOrThrow({
      where: { tenantId: tenantA, shipmentId: shipment.id },
    });
    const saleReturn = await context.run({ tenantId: tenantA }, () => service.createSaleReturn({
      shipmentId: shipment.id,
      items: [{ shipmentItemId: shipmentItem.id, quantity: 4 }],
    }, userA));
    await context.run({ tenantId: tenantA }, () => service.approveSaleReturn(saleReturn.id));
    await context.run({ tenantId: tenantA }, () => service.completeSaleReturn(saleReturn.id, userA));
    await expect(
      context.run({ tenantId: tenantA }, () => service.completeSaleReturn(saleReturn.id, userA)),
    ).rejects.toThrow('销售退货已处理');
    await expectInventory({ quantity: 10, locked: 0, available: 10 });
    expect(await prisma.inventoryLog.count({
      where: { tenantId: tenantA, type: 'IN_SALE_RETURN', bizId: saleReturn.id },
    })).toBe(1);

    const refund = await context.run({ tenantId: tenantA }, () => service.createRefund({
      paymentId,
      amount: 100,
      reason: 'integration lifecycle',
    }, userA));
    if (!refund) throw new Error('退款记录创建失败');
    await context.run({ tenantId: tenantA }, () => service.completeRefund(refund.id, `${prefix}-refund`));
    await context.run({ tenantId: tenantA }, () => service.completeRefund(refund.id, `${prefix}-refund`));

    const [storedOrder, account, storedRefund] = await Promise.all([
      prisma.order.findUniqueOrThrow({ where: { id: orderId } }),
      prisma.balanceAccount.findFirstOrThrow({ where: { tenantId: tenantA, customerId: customerA } }),
      prisma.paymentRefund.findUniqueOrThrow({ where: { id: refund.id } }),
    ]);
    expect(storedOrder).toMatchObject({ status: 'REFUNDED', payStatus: 'REFUNDED' });
    expect(storedOrder.paid).toEqual(new Prisma.Decimal(0));
    expect(account.availableBalance).toEqual(new Prisma.Decimal(100));
    expect(storedRefund.status).toBe('SUCCESS');
    expect(await prisma.balanceLog.count({
      where: { tenantId: tenantA, operationKey: `balance-refund:${refund.id}` },
    })).toBe(1);
    await expect(
      context.run({ tenantId: tenantA }, () => service.createRefund({
        paymentId,
        amount: 1,
      }, userA)),
    ).rejects.toThrow('退款金额超过可退金额');
  });

  it('hides tenant A fulfillment rows and rejects cross-tenant printer references', async () => {
    await expect(
      context.run({ tenantId: tenantB }, () => service.getOrder(orderId)),
    ).rejects.toThrow('订单不存在');
    await expect(
      context.run({ tenantId: tenantB }, () => service.completePayment(paymentId)),
    ).rejects.toThrow('支付记录不存在');

    const template = await context.run({ tenantId: tenantA }, () => service.createPrintTemplate({
      name: `${prefix}-template-a`,
      bizType: 'SHIPMENT',
    }));
    const printer = await context.run({ tenantId: tenantB }, () => service.createPrinter({
      name: `${prefix}-printer-b`,
      device: `${prefix}-device-b`,
    }));
    await expect(
      context.run({ tenantId: tenantB }, () => service.createPrinterConfig({
        name: `${prefix}-cross-config`,
        templateId: template.id,
        printerId: printer.id,
      })),
    ).rejects.toThrow('关联数据不存在或不属于当前租户');
    await expect(
      context.run({ tenantId: tenantB }, () => service.listPrintTemplates()),
    ).resolves.toEqual([]);
  });

  async function expectInventory(expected: {
    quantity: number;
    locked: number;
    available: number;
  }): Promise<void> {
    const inventory = await prisma.inventory.findFirstOrThrow({
      where: { tenantId: tenantA, skuId: skuA, warehouseId: warehouseA },
    });
    expect(inventory).toMatchObject(expected);
  }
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
