import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import request = require('supertest');
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { JwtAuthGuard } from '@/domains/auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '@/domains/auth/guards/permissions.guard';
import { CatalogController } from '@/domains/catalog/catalog.controller';
import { CatalogService } from '@/domains/catalog/catalog.service';
import { FulfillmentController } from '@/domains/fulfillment/fulfillment.controller';
import { FulfillmentService } from '@/domains/fulfillment/fulfillment.service';
import { InventoryController } from '@/domains/inventory/inventory.controller';
import { InventoryLedgerService } from '@/domains/inventory/inventory-ledger.service';
import { ProcurementService } from '@/domains/inventory/procurement.service';
import { PrismaService } from '@/infrastructure/prisma/prisma.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { TenantRelationPolicy } from '@/infrastructure/prisma/tenant-relation-policy';

const databaseUrl = process.env.DATABASE_URL;
const reachable = databaseUrl ? canReachDatabase(databaseUrl) : false;
const describePostgres = databaseUrl && (reachable || process.env.CI === 'true')
  ? describe
  : describe.skip;

describePostgres('management HTTP workflows against PostgreSQL', () => {
  const suffix = randomUUID().replaceAll('-', '');
  const context = new TenantContextService();
  let app: INestApplication;
  let prisma: PrismaService;
  let tenantA: number;
  let tenantB: number;
  let userA: number;
  let userB: number;
  let unitA: number;
  let unitB: number;
  let categoryA: number;
  let categoryB: number;
  let brandA: number;
  let brandB: number;
  let warehouseA: number;
  let warehouseA2: number;
  let warehouseB: number;
  let supplierA: number;
  let supplierB: number;
  let customerA: number;
  let customerB: number;
  let productA: number;
  let productB: number;
  let skuA: number;

  const http = () => request(app.getHttpServer());
  const tenantHeaders = (tenantId: number) => ({
    'x-test-tenant-id': String(tenantId),
    'x-test-user-id': String(tenantId === tenantA ? userA : userB),
  });

  beforeAll(async () => {
    prisma = new PrismaService(context);
    await prisma.$connect();
    const tenantPrisma = new TenantPrismaService(
      prisma,
      context,
      new TenantRelationPolicy(prisma),
    );
    const ledger = new InventoryLedgerService();
    const catalog = new CatalogService(tenantPrisma);
    const procurement = new ProcurementService(tenantPrisma, ledger);
    const fulfillment = new FulfillmentService(tenantPrisma, ledger);

    const module = await Test.createTestingModule({
      controllers: [CatalogController, InventoryController, FulfillmentController],
      providers: [
        { provide: CatalogService, useValue: catalog },
        { provide: ProcurementService, useValue: procurement },
        { provide: FulfillmentService, useValue: fulfillment },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(new ManagementTestGuard())
      .overrideGuard(PermissionsGuard)
      .useValue(new ManagementTestGuard())
      .compile();

    app = module.createNestApplication();
    app.use((req: any, _res: any, next: () => void) => {
      const tenantId = Number(req.headers['x-test-tenant-id']);
      context.run({ tenantId }, next);
    });
    app.useGlobalPipes(new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }));
    await app.init();

    const tenants = await prisma.$transaction([
      prisma.tenant.create({
        data: { name: `HTTP tenant A ${suffix}`, code: `http_a_${suffix}` },
      }),
      prisma.tenant.create({
        data: { name: `HTTP tenant B ${suffix}`, code: `http_b_${suffix}` },
      }),
    ]);
    tenantA = tenants[0].id;
    tenantB = tenants[1].id;
    const users = await prisma.$transaction([
      prisma.user.create({
        data: {
          tenantId: tenantA,
          username: `http_admin_${suffix}_a`,
          password: 'integration-only',
        },
      }),
      prisma.user.create({
        data: {
          tenantId: tenantB,
          username: `http_admin_${suffix}_b`,
          password: 'integration-only',
        },
      }),
    ]);
    userA = users[0].id;
    userB = users[1].id;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (!prisma) return;
    const tenantIds = [tenantA, tenantB].filter(Boolean);
    try {
      await prisma.paymentRefund.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.payment.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.saleReturnItem.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.saleReturn.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.shipmentItem.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.shipment.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.orderItem.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.order.deleteMany({ where: { tenantId: { in: tenantIds } } });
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
      await prisma.printerConfig.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.printer.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.printTemplate.deleteMany({ where: { tenantId: { in: tenantIds } } });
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
      await prisma.user.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    } finally {
      await prisma.onModuleDestroy();
    }
  });

  it('replays Stage 1 CRUD over HTTP and rejects cross-tenant management access', async () => {
    const [createdUnitA, createdUnitB] = await Promise.all([
      http().post('/units').set(tenantHeaders(tenantA)).send({ name: '件', code: 'EA' }).expect(201),
      http().post('/units').set(tenantHeaders(tenantB)).send({ name: '件', code: 'EA' }).expect(201),
    ]);
    unitA = createdUnitA.body.id;
    unitB = createdUnitB.body.id;

    const [createdCategoryA, createdCategoryB] = await Promise.all([
      http().post('/categories').set(tenantHeaders(tenantA)).send({ name: '水果', code: 'FRUIT' }).expect(201),
      http().post('/categories').set(tenantHeaders(tenantB)).send({ name: '水果', code: 'FRUIT' }).expect(201),
    ]);
    categoryA = createdCategoryA.body.id;
    categoryB = createdCategoryB.body.id;

    const [createdBrandA, createdBrandB] = await Promise.all([
      http().post('/brands').set(tenantHeaders(tenantA)).send({ name: '同名品牌' }).expect(201),
      http().post('/brands').set(tenantHeaders(tenantB)).send({ name: '同名品牌' }).expect(201),
    ]);
    brandA = createdBrandA.body.id;
    brandB = createdBrandB.body.id;

    const createdWarehouseA = await http()
      .post('/warehouses')
      .set(tenantHeaders(tenantA))
      .send({ name: '主仓', code: 'MAIN', isDefault: true })
      .expect(201);
    warehouseA = createdWarehouseA.body.id;
    warehouseA2 = (await http()
      .post('/warehouses')
      .set(tenantHeaders(tenantA))
      .send({ name: '分仓', code: 'SECOND' })
      .expect(201)).body.id;
    warehouseB = (await http()
      .post('/warehouses')
      .set(tenantHeaders(tenantB))
      .send({ name: '主仓', code: 'MAIN', isDefault: true })
      .expect(201)).body.id;

    supplierA = (await http()
      .post('/suppliers')
      .set(tenantHeaders(tenantA))
      .send({ name: '同名供应商', code: 'SUPPLIER' })
      .expect(201)).body.id;
    supplierB = (await http()
      .post('/suppliers')
      .set(tenantHeaders(tenantB))
      .send({ name: '同名供应商', code: 'SUPPLIER' })
      .expect(201)).body.id;

    customerA = (await http()
      .post('/customers')
      .set(tenantHeaders(tenantA))
      .send({ name: '同名客户', code: 'CUSTOMER', phone: '13800000000' })
      .expect(201)).body.id;
    customerB = (await http()
      .post('/customers')
      .set(tenantHeaders(tenantB))
      .send({ name: '同名客户', code: 'CUSTOMER', phone: '13800000000' })
      .expect(201)).body.id;

    const productPayload = (
      name: string,
      categoryId: number,
      brandId: number,
      unitId: number,
    ) => ({
      name,
      spuCode: 'APPLE',
      categoryId,
      brandId,
      unitId,
      mallEnabled: true,
      skus: [{
        skuCode: 'APPLE-001',
        specs: { size: 'M' },
        costPrice: 5,
        salePrice: 10,
      }],
    });
    const [createdProductA, createdProductB] = await Promise.all([
      http().post('/products').set(tenantHeaders(tenantA))
        .send(productPayload('租户 A 苹果', categoryA, brandA, unitA)).expect(201),
      http().post('/products').set(tenantHeaders(tenantB))
        .send(productPayload('租户 B 苹果', categoryB, brandB, unitB)).expect(201),
    ]);
    productA = createdProductA.body.id;
    productB = createdProductB.body.id;
    skuA = createdProductA.body.skus[0].id;

    await http().patch(`/products/${productA}`).set(tenantHeaders(tenantA))
      .send({ name: '租户 A 精品苹果' }).expect(200);
    await http().patch(`/products/${productA}/mall`).set(tenantHeaders(tenantA))
      .send({ name: '商城精品苹果', isHot: true, hotSort: 1 }).expect(200);
    const visibleA = await http().get('/products').set(tenantHeaders(tenantA)).expect(200);
    const visibleB = await http().get('/products').set(tenantHeaders(tenantB)).expect(200);
    expect(visibleA.body.list.map((item: any) => item.id)).toEqual([productA]);
    expect(visibleB.body.list.map((item: any) => item.id)).toEqual([productB]);

    await http().get(`/products/${productA}`).set(tenantHeaders(tenantB)).expect(404);
    await http().patch(`/products/${productA}`).set(tenantHeaders(tenantB))
      .send({ name: '越权修改' }).expect(404);
    await http().post('/products').set(tenantHeaders(tenantB)).send({
      ...productPayload('跨租户商品', categoryA, brandB, unitB),
      spuCode: 'CROSS',
      skus: [{ skuCode: 'CROSS-001', specs: {}, costPrice: 1, salePrice: 2 }],
    }).expect(400);
    await http().post('/units').set(tenantHeaders(tenantA))
      .send({ name: '非法租户字段', code: 'FORGED', tenantId: tenantB }).expect(400);
  });

  it('replays Stage 2 and Stage 3 operations over HTTP with database reconciliation', async () => {
    const purchase = await http().post('/purchases').set(tenantHeaders(tenantA)).send({
      supplierId: supplierA,
      warehouseId: warehouseA,
      items: [{ skuId: skuA, quantity: 10, price: 5 }],
    }).expect(201);
    await http().post(`/purchases/${purchase.body.id}/approve`)
      .set(tenantHeaders(tenantA)).expect(201);

    const receipt = await http().post('/purchase-receipts').set(tenantHeaders(tenantA)).send({
      purchaseId: purchase.body.id,
      items: [{ skuId: skuA, quantity: 10 }],
    }).expect(201);
    await http().post(`/purchase-receipts/${receipt.body.id}/confirm`)
      .set(tenantHeaders(tenantA)).expect(201);

    const purchaseReturn = await http().post('/purchase-returns')
      .set(tenantHeaders(tenantA)).send({
        receiptId: receipt.body.id,
        items: [{ skuId: skuA, quantity: 1 }],
      }).expect(201);
    await http().post(`/purchase-returns/${purchaseReturn.body.id}/approve`)
      .set(tenantHeaders(tenantA)).expect(201);
    await http().post(`/purchase-returns/${purchaseReturn.body.id}/complete`)
      .set(tenantHeaders(tenantA)).expect(201);

    const transfer = await http().post('/transfers').set(tenantHeaders(tenantA)).send({
      fromId: warehouseA,
      toId: warehouseA2,
      items: [{ skuId: skuA, quantity: 2 }],
    }).expect(201);
    await http().post(`/transfers/${transfer.body.id}/out`)
      .set(tenantHeaders(tenantA)).expect(201);
    await http().post(`/transfers/${transfer.body.id}/in`)
      .set(tenantHeaders(tenantA)).expect(201);

    const adjustment = await http().post('/adjustments').set(tenantHeaders(tenantA)).send({
      warehouseId: warehouseA2,
      items: [{ skuId: skuA, actualQty: 3 }],
    }).expect(201);
    await http().post(`/adjustments/${adjustment.body.id}/approve`)
      .set(tenantHeaders(tenantA)).expect(201);
    await http().post(`/adjustments/${adjustment.body.id}/complete`)
      .set(tenantHeaders(tenantA)).expect(201);

    await http().post('/purchases').set(tenantHeaders(tenantB)).send({
      supplierId: supplierA,
      warehouseId: warehouseB,
      items: [{ skuId: skuA, quantity: 1, price: 1 }],
    }).expect(400);
    const inventoryB = await http().get('/inventories')
      .set(tenantHeaders(tenantB)).expect(200);
    expect(inventoryB.body.total).toBe(0);

    const order = await http().post('/orders').set(tenantHeaders(tenantA)).send({
      customerId: customerA,
      items: [{ skuId: skuA, warehouseId: warehouseA, quantity: 3, price: 10 }],
    }).expect(201);
    await http().post(`/orders/${order.body.id}/confirm`)
      .set(tenantHeaders(tenantA)).expect(201);

    const payment = await http().post('/payments').set(tenantHeaders(tenantA)).send({
      type: 'RECEIPT',
      bizType: 'SALE_ORDER',
      orderId: order.body.id,
      amount: 30,
      method: 'CASH',
    }).expect(201);
    await http().post(`/payments/${payment.body.id}/complete`)
      .set(tenantHeaders(tenantA)).send({ thirdTradeNo: `cash-${suffix}` }).expect(201);

    const orderDetail = await http().get(`/orders/${order.body.id}`)
      .set(tenantHeaders(tenantA)).expect(200);
    const orderItemId = orderDetail.body.items[0].id;
    const shipment = await http().post('/shipments').set(tenantHeaders(tenantA)).send({
      orderId: order.body.id,
      warehouseId: warehouseA,
      items: [{ orderItemId, quantity: 3 }],
      logisticsCompany: 'Acceptance Express',
    }).expect(201);
    await http().post(`/shipments/${shipment.body.id}/ship`)
      .set(tenantHeaders(tenantA)).expect(201);
    await http().post(`/shipments/${shipment.body.id}/receive`)
      .set(tenantHeaders(tenantA)).expect(201);

    const receivedOrder = await http().get(`/orders/${order.body.id}`)
      .set(tenantHeaders(tenantA)).expect(200);
    const shipmentItemId = receivedOrder.body.shipments[0].items[0].id;
    const saleReturn = await http().post('/sale-returns').set(tenantHeaders(tenantA)).send({
      shipmentId: shipment.body.id,
      items: [{ shipmentItemId, quantity: 1 }],
    }).expect(201);
    await http().post(`/sale-returns/${saleReturn.body.id}/approve`)
      .set(tenantHeaders(tenantA)).expect(201);
    await http().post(`/sale-returns/${saleReturn.body.id}/complete`)
      .set(tenantHeaders(tenantA)).expect(201);

    const refund = await http().post('/payment-refunds').set(tenantHeaders(tenantA)).send({
      paymentId: payment.body.id,
      amount: 10,
      reason: 'HTTP acceptance return',
    }).expect(201);
    await http().post(`/payment-refunds/${refund.body.id}/complete`)
      .set(tenantHeaders(tenantA)).send({ thirdRefundNo: `refund-${suffix}` }).expect(201);

    const template = await http().post('/print-templates').set(tenantHeaders(tenantA)).send({
      name: '销售单模板',
      bizType: 'SALE_ORDER',
      content: { title: '销售单' },
    }).expect(201);
    const printer = await http().post('/printers').set(tenantHeaders(tenantA)).send({
      name: '验收打印机',
      device: `device-${suffix}`,
    }).expect(201);
    const printerConfig = await http().post('/printer-configs')
      .set(tenantHeaders(tenantA)).send({
        name: '销售单打印配置',
        templateId: template.body.id,
        printerId: printer.body.id,
        copies: 1,
      }).expect(201);

    await http().get(`/orders/${order.body.id}`).set(tenantHeaders(tenantB)).expect(404);
    await http().post('/shipments').set(tenantHeaders(tenantB)).send({
      orderId: order.body.id,
      warehouseId: warehouseB,
      items: [{ orderItemId, quantity: 1 }],
    }).expect(404);
    await http().patch(`/printer-configs/${printerConfig.body.id}`)
      .set(tenantHeaders(tenantB)).send({ copies: 2 }).expect(404);

    const [mainInventory, secondInventory, logs, reconciledOrder] = await Promise.all([
      prisma.inventory.findUniqueOrThrow({
        where: { tenantId_skuId_warehouseId: { tenantId: tenantA, skuId: skuA, warehouseId: warehouseA } },
      }),
      prisma.inventory.findUniqueOrThrow({
        where: { tenantId_skuId_warehouseId: { tenantId: tenantA, skuId: skuA, warehouseId: warehouseA2 } },
      }),
      prisma.inventoryLog.findMany({ where: { tenantId: tenantA, skuId: skuA } }),
      prisma.order.findUniqueOrThrow({ where: { tenantId_id: { tenantId: tenantA, id: order.body.id } } }),
    ]);
    expect({ quantity: mainInventory.quantity, locked: mainInventory.locked }).toEqual({
      quantity: 5,
      locked: 0,
    });
    expect({ quantity: secondInventory.quantity, locked: secondInventory.locked }).toEqual({
      quantity: 3,
      locked: 0,
    });
    expect(logs.reduce((sum, log) => sum + log.quantity, 0)).toBe(8);
    expect(reconciledOrder.status).toBe('COMPLETED');
    expect(reconciledOrder.payStatus).toBe('PARTIAL');
    expect(reconciledOrder.paid.toString()).toBe('20');
    expect(reconciledOrder.payable.toString()).toBe('30');

    expect(supplierB).toBeGreaterThan(0);
    expect(customerB).toBeGreaterThan(0);
  });
});

class ManagementTestGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const userId = Number(request.headers['x-test-user-id']);
    request.user = { userId, sub: userId };
    return true;
  }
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
