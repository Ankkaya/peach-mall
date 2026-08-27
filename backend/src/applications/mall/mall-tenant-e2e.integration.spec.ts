import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { FulfillmentService } from '@/domains/fulfillment/fulfillment.service';
import { InventoryLedgerService } from '@/domains/inventory/inventory-ledger.service';
import { PrismaService } from '@/infrastructure/prisma/prisma.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { TenantRelationPolicy } from '@/infrastructure/prisma/tenant-relation-policy';
import { MallService } from './mall.service';

const databaseUrl = process.env.DATABASE_URL;
const reachable = databaseUrl ? canReachDatabase(databaseUrl) : false;
const describePostgres = databaseUrl && (reachable || process.env.CI === 'true') ? describe : describe.skip;

describePostgres('mall customer double-tenant flow against PostgreSQL', () => {
  const suffix = randomUUID().replaceAll('-', '');
  const context = new TenantContextService();
  const jwt = new JwtService();
  let prisma: PrismaService;
  let service: MallService;
  let tenantA: number;
  let tenantB: number;
  let customerA: number;
  let customerB: number;

  beforeAll(async () => {
    prisma = new PrismaService(context);
    await prisma.$connect();
    const tenantPrisma = new TenantPrismaService(prisma, context, new TenantRelationPolicy(prisma));
    const [a, b] = await prisma.$transaction([
      prisma.tenant.create({ data: { name: `mall-e2e-a-${suffix}`, code: `mall_e2e_a_${suffix}` } }),
      prisma.tenant.create({ data: { name: `mall-e2e-b-${suffix}`, code: `mall_e2e_b_${suffix}` } }),
    ]);
    tenantA = a.id;
    tenantB = b.id;
    const provider = { exchangeCode: jest.fn().mockResolvedValue({ openId: `same-openid-${suffix}` }) };
    const fulfillment = new FulfillmentService(tenantPrisma, new InventoryLedgerService());
    service = new MallService(tenantPrisma, jwt, fulfillment, provider as any);
  });

  afterAll(async () => {
    if (!prisma) return;
    const tenantIds = [tenantA, tenantB].filter(Boolean);
    try {
      await prisma.review.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.productReviewStat.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.couponReceive.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.coupon.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.cart.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.orderItem.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.order.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.inventoryLog.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.inventory.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.balanceLog.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.balanceAccount.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.customerAddress.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.productSkuMallInfo.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.productMallStat.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.productMallInfo.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.productSku.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.product.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.warehouse.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.category.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.unit.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.customer.deleteMany({ where: { tenantId: { in: tenantIds } } });
      await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    } finally {
      await prisma.onModuleDestroy();
    }
  });

  it('binds the same WeChat identity independently and prevents cross-tenant customer access', async () => {
    const tokensA = await context.run({ tenantId: tenantA }, () => service.wechatLogin({ code: 'code-a' }));
    const tokensB = await context.run({ tenantId: tenantB }, () => service.wechatLogin({ code: 'code-b' }));
    const payloadA = jwt.verify<{ sub: number; tenantId: number; kind: string }>(tokensA.token, { secret: 'your-secret-key' });
    const payloadB = jwt.verify<{ sub: number; tenantId: number; kind: string }>(tokensB.token, { secret: 'your-secret-key' });
    customerA = payloadA.sub;
    customerB = payloadB.sub;
    expect(payloadA).toMatchObject({ tenantId: tenantA, kind: 'customer' });
    expect(payloadB).toMatchObject({ tenantId: tenantB, kind: 'customer' });
    expect(customerA).not.toBe(customerB);

    await prisma.customerAddress.createMany({ data: [
      { tenantId: tenantA, customerId: customerA, receiverName: 'A', receiverPhone: '1', address: 'tenant-a' },
      { tenantId: tenantB, customerId: customerB, receiverName: 'B', receiverPhone: '2', address: 'tenant-b' },
    ] });
    const visibleA = await context.run({ tenantId: tenantA }, () => service.addresses(customerA));
    const crossRead = await context.run({ tenantId: tenantB }, () => service.addresses(customerA));
    expect(visibleA.map(item => item.address)).toEqual(['tenant-a']);
    expect(crossRead).toEqual([]);

    await expect(context.run({ tenantId: tenantB }, () => service.refresh(tokensA.refreshToken))).rejects.toThrow('刷新令牌无效');
    await expect(context.run({ tenantId: tenantA }, () => service.refresh(tokensA.refreshToken))).resolves.toEqual(expect.objectContaining({ token: expect.any(String) }));
  });

  it('isolates products, carts, coupons, balances, orders and reviews end to end', async () => {
    const [unitA, unitB] = await prisma.$transaction([
      prisma.unit.create({ data: { tenantId: tenantA, name: '件', code: `EA_${suffix}_A` } }),
      prisma.unit.create({ data: { tenantId: tenantB, name: '件', code: `EA_${suffix}_B` } }),
    ]);
    const [categoryA, categoryB, warehouseA, warehouseB] = await prisma.$transaction([
      prisma.category.create({ data: { tenantId: tenantA, name: 'A 分类', code: `CAT_${suffix}_A` } }),
      prisma.category.create({ data: { tenantId: tenantB, name: 'B 分类', code: `CAT_${suffix}_B` } }),
      prisma.warehouse.create({ data: { tenantId: tenantA, name: 'A 仓', code: `WH_${suffix}_A` } }),
      prisma.warehouse.create({ data: { tenantId: tenantB, name: 'B 仓', code: `WH_${suffix}_B` } }),
    ]);
    const [productA, productB] = await prisma.$transaction([
      prisma.product.create({
        data: {
          tenantId: tenantA,
          name: 'A 商品',
          spuCode: `SPU_${suffix}_A`,
          categoryId: categoryA.id,
          unitId: unitA.id,
          images: [],
          isEnabled: true,
          mallEnabled: true,
        },
      }),
      prisma.product.create({
        data: {
          tenantId: tenantB,
          name: 'B 商品',
          spuCode: `SPU_${suffix}_B`,
          categoryId: categoryB.id,
          unitId: unitB.id,
          images: [],
          isEnabled: true,
          mallEnabled: true,
        },
      }),
    ]);
    const [skuA, skuB] = await prisma.$transaction([
      prisma.productSku.create({
        data: {
          tenantId: tenantA,
          productId: productA.id,
          skuCode: `SKU_${suffix}_A`,
          specs: {},
          costPrice: new Prisma.Decimal(5),
          salePrice: new Prisma.Decimal(10),
        },
      }),
      prisma.productSku.create({
        data: {
          tenantId: tenantB,
          productId: productB.id,
          skuCode: `SKU_${suffix}_B`,
          specs: {},
          costPrice: new Prisma.Decimal(6),
          salePrice: new Prisma.Decimal(12),
        },
      }),
    ]);
    await prisma.$transaction([
      prisma.inventory.create({
        data: { tenantId: tenantA, skuId: skuA.id, warehouseId: warehouseA.id, quantity: 5, available: 5 },
      }),
      prisma.inventory.create({
        data: { tenantId: tenantB, skuId: skuB.id, warehouseId: warehouseB.id, quantity: 5, available: 5 },
      }),
    ]);

    await context.run({ tenantId: tenantA }, () => service.upsertCart(customerA, {
      skuId: skuA.id,
      quantity: 2,
      selected: true,
    }));
    await expect(
      context.run({ tenantId: tenantB }, () => service.upsertCart(customerB, {
        skuId: skuA.id,
        quantity: 1,
      })),
    ).rejects.toThrow('商品不存在或未上架');
    await expect(context.run({ tenantId: tenantB }, () => service.carts(customerA))).resolves.toEqual([]);

    const now = Date.now();
    const [couponA, couponB] = await prisma.$transaction([
      prisma.coupon.create({
        data: {
          tenantId: tenantA,
          name: 'A 优惠券',
          code: `COUPON_${suffix}_A`,
          type: 'CASH',
          thresholdAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(2),
          totalCount: 10,
          startTime: new Date(now - 60_000),
          endTime: new Date(now + 60_000),
        },
      }),
      prisma.coupon.create({
        data: {
          tenantId: tenantB,
          name: 'B 优惠券',
          code: `COUPON_${suffix}_B`,
          type: 'CASH',
          thresholdAmount: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(2),
          totalCount: 10,
          startTime: new Date(now - 60_000),
          endTime: new Date(now + 60_000),
        },
      }),
    ]);
    const receiveA = await context.run({ tenantId: tenantA }, () => service.claimCoupon(customerA, couponA.id));
    await context.run({ tenantId: tenantB }, () => service.claimCoupon(customerB, couponB.id));
    await expect(
      context.run({ tenantId: tenantB }, () => service.claimCoupon(customerB, couponA.id)),
    ).rejects.toThrow('优惠券不可领取');
    await expect(context.run({ tenantId: tenantB }, () => service.receives(customerA))).resolves.toEqual([]);

    await context.run({ tenantId: tenantA }, () => service.balance(customerA));
    await context.run({ tenantId: tenantB }, () => service.balance(customerB));
    await context.run({ tenantId: tenantA }, () => service.adjustBalance({
      customerId: customerA,
      amount: 50,
      reason: 'isolation fixture',
      operationKey: `${suffix}:balance:a`,
    }));
    await expect(
      context.run({ tenantId: tenantB }, () => service.adjustBalance({
        customerId: customerA,
        amount: 1,
        reason: 'cross tenant',
        operationKey: `${suffix}:balance:cross`,
      })),
    ).rejects.toThrow('余额账户不存在');
    await expect(context.run({ tenantId: tenantB }, () => service.balanceLogs(customerA))).resolves.toEqual([]);

    const addressA = await prisma.customerAddress.findFirstOrThrow({
      where: { tenantId: tenantA, customerId: customerA },
    });
    const orderA = await context.run({ tenantId: tenantA }, () => service.checkout(customerA, {
      addressId: addressA.id,
      couponReceiveId: receiveA.id,
    }));
    if (!orderA) throw new Error('商城订单创建失败');
    const orderItemA = await prisma.orderItem.findFirstOrThrow({
      where: { tenantId: tenantA, orderId: orderA.id },
    });
    await prisma.order.update({
      where: { id: orderA.id },
      data: { status: 'COMPLETED', shipStatus: 'RECEIVED' },
    });
    await prisma.orderItem.update({
      where: { id: orderItemA.id },
      data: { shipped: orderItemA.quantity },
    });
    const reviewA = await context.run({ tenantId: tenantA }, () => service.createReview(customerA, {
      orderItemId: orderItemA.id,
      rating: 5,
      content: 'tenant A review',
      images: [],
    }));
    await context.run({ tenantId: tenantA }, () => service.auditReview(reviewA.id, { status: 'APPROVED' }));

    const [productsA, productsB, ordersA, reviewsA] = await Promise.all([
      context.run({ tenantId: tenantA }, () => service.products()),
      context.run({ tenantId: tenantB }, () => service.products()),
      context.run({ tenantId: tenantA }, () => service.orders(customerA)),
      context.run({ tenantId: tenantA }, () => service.reviews(customerA)),
    ]);
    expect(productsA.map((item) => item.id)).toEqual([productA.id]);
    expect(productsB.map((item) => item.id)).toEqual([productB.id]);
    expect(ordersA.map((item) => item.id)).toEqual([orderA.id]);
    expect(reviewsA.map((item) => item.id)).toEqual([reviewA.id]);
    await expect(context.run({ tenantId: tenantB }, () => service.product(productA.id))).resolves.toBeNull();
    await expect(context.run({ tenantId: tenantB }, () => service.orders(customerA))).resolves.toEqual([]);
    await expect(context.run({ tenantId: tenantB }, () => service.order(customerB, orderA.id))).resolves.toBeNull();
    await expect(context.run({ tenantId: tenantB }, () => service.reviews(customerA))).resolves.toEqual([]);
    await expect(
      context.run({ tenantId: tenantB }, () => service.createReview(customerB, {
        orderItemId: orderItemA.id,
        rating: 5,
      })),
    ).rejects.toThrow('该订单明细暂不可评价');
  });
});

function canReachDatabase(connectionString: string): boolean {
  const probe = [
    "const { Client } = require('pg');",
    'const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 1000 });',
    'client.connect().then(() => client.end()).then(() => process.exit(0)).catch(() => process.exit(1));',
  ].join('');
  return spawnSync(process.execPath, ['-e', probe], {
    cwd: process.cwd(), env: { ...process.env, DATABASE_URL: connectionString }, stdio: 'ignore', timeout: 3000,
  }).status === 0;
}
