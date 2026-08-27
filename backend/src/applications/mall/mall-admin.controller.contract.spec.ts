import { CanActivate, ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { JwtAuthGuard } from '@/auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '@/auth/guards/permissions.guard';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { MallAdminController } from './mall-admin.controller';
import { MallService } from './mall.service';

describe('MallAdminController HTTP contract', () => {
  let app: INestApplication;
  const tx = {
    coupon: { findFirst: jest.fn() },
    couponExchangeCode: { createMany: jest.fn() },
    mallRechargeActivity: { count: jest.fn() },
    mallRechargePackage: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    mallRechargePackageActivity: { createMany: jest.fn(), deleteMany: jest.fn() },
  };
  const prisma = {
    requireTenantId: jest.fn(() => 42),
    withTenantWhere: jest.fn((where = {}) => ({ tenantId: 42, ...where })),
    runInTransaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    couponExchangeCode: { findMany: jest.fn() },
    balanceRechargeOrder: { findMany: jest.fn() },
    mallRechargePackage: { findMany: jest.fn() },
    mallRechargeActivity: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
  };
  const mall = {
    adjustBalance: jest.fn(),
    replyReview: jest.fn(),
  };
  const allow: CanActivate = {
    canActivate(_context: ExecutionContext) { return true; },
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [MallAdminController],
      providers: [
        { provide: TenantPrismaService, useValue: prisma },
        { provide: MallService, useValue: mall },
      ],
    })
      .overrideGuard(JwtAuthGuard).useValue(allow)
      .overrideGuard(PermissionsGuard).useValue(allow)
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => app.close());
  afterEach(() => jest.clearAllMocks());

  it('creates bounded exchange codes with the trusted tenant and strips a forged tenantId', async () => {
    tx.coupon.findFirst.mockResolvedValue({ id: 7 });
    tx.couponExchangeCode.createMany.mockResolvedValue({ count: 2 });

    await request(app.getHttpServer())
      .post('/mall-admin/coupon-exchange-codes')
      .send({ couponId: '7', count: '2', tenantId: 999 })
      .expect(201)
      .expect({ count: 2 });

    const rows = tx.couponExchangeCode.createMany.mock.calls[0][0].data;
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ tenantId: 42, couponId: 7, code: expect.stringMatching(/^CP[A-F0-9]{20}$/) }),
    ]));
    await request(app.getHttpServer())
      .post('/mall-admin/coupon-exchange-codes')
      .send({ couponId: 7, count: 10001 })
      .expect(400);
  });

  it('exposes tenant-scoped exchange-code and recharge-order lists', async () => {
    prisma.couponExchangeCode.findMany.mockResolvedValue([{ id: 1, code: 'CP1' }]);
    prisma.balanceRechargeOrder.findMany.mockResolvedValue([{ id: 2, rechargeNo: 'RC1' }]);

    await request(app.getHttpServer()).get('/mall-admin/coupon-exchange-codes').expect(200).expect([{ id: 1, code: 'CP1' }]);
    await request(app.getHttpServer()).get('/mall-admin/recharge-orders').expect(200).expect([{ id: 2, rechargeNo: 'RC1' }]);
    expect(prisma.withTenantWhere).toHaveBeenCalledWith();
    expect(prisma.withTenantWhere).toHaveBeenCalledWith({ deletedAt: null });
  });

  it('forwards validated balance adjustments without accepting client tenant identity', async () => {
    mall.adjustBalance.mockResolvedValue({ id: 9, balanceAfter: '88.00' });
    await request(app.getHttpServer())
      .post('/mall-admin/balance-adjustments')
      .send({ customerId: '5', amount: '-12', reason: '售后修正', operationKey: 'admin-adjust-1', tenantId: 999 })
      .expect(201)
      .expect({ id: 9, balanceAfter: '88.00' });
    expect(mall.adjustBalance).toHaveBeenCalledWith({ customerId: 5, amount: -12, reason: '售后修正', operationKey: 'admin-adjust-1' });
  });

  it('creates recharge packages with validated tenant-local activity membership', async () => {
    tx.mallRechargeActivity.count.mockResolvedValue(2);
    tx.mallRechargePackage.create.mockResolvedValue({ id: 11, tenantId: 42, name: '百元套餐', rechargeAmount: '100', bonusAmount: '0' });
    tx.mallRechargePackage.findFirst.mockResolvedValue({
      id: 11,
      tenantId: 42,
      name: '百元套餐',
      rechargeAmount: '100',
      bonusAmount: '0',
      activities: [{ activity: { id: 5, name: '首充' } }, { activity: { id: 6, name: '周末' } }],
    });

    await request(app.getHttpServer())
      .post('/mall-admin/recharge-packages')
      .send({ name: '百元套餐', rechargeAmount: '100', activityIds: ['5', '6'], tenantId: 999 })
      .expect(201)
      .expect((response) => {
        expect(response.body.activities).toEqual([{ id: 5, name: '首充' }, { id: 6, name: '周末' }]);
      });
    expect(tx.mallRechargePackage.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: 42, name: '百元套餐' }) });
    expect(tx.mallRechargePackageActivity.createMany).toHaveBeenCalledWith({ data: [
      { tenantId: 42, packageId: 11, activityId: 5, sort: 0 },
      { tenantId: 42, packageId: 11, activityId: 6, sort: 1 },
    ] });

    tx.mallRechargeActivity.count.mockResolvedValueOnce(1);
    await request(app.getHttpServer())
      .post('/mall-admin/recharge-packages')
      .send({ name: '非法套餐', rechargeAmount: 100, activityIds: [5, 999] })
      .expect(400);
  });

  it('supports a validated PATCH reply action for the management UI', async () => {
    await request(app.getHttpServer()).patch('/mall-admin/reviews/3/reply').send({ content: '' }).expect(400);
    mall.replyReview.mockResolvedValue({ id: 3 });
    await request(app.getHttpServer()).patch('/mall-admin/reviews/3/reply').send({ content: '感谢支持' }).expect(200).expect({ id: 3 });
    expect(mall.replyReview).toHaveBeenCalledWith(3, { content: '感谢支持' });
  });
});
