import { CanActivate, ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { CustomerTokenGuard } from './customer-token.guard';
import { MallController } from './mall.controller';
import { MallService } from './mall.service';

describe('MallController HTTP contract', () => {
  let app: INestApplication;
  const service = {
    wechatLogin: jest.fn(),
    checkout: jest.fn(),
    payOrder: jest.fn(),
    products: jest.fn(),
  };
  const customerGuard: CanActivate = {
    canActivate(context: ExecutionContext) {
      context.switchToHttp().getRequest().customer = { id: 20, tenantId: 7 };
      return true;
    },
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [MallController],
      providers: [{ provide: MallService, useValue: service }],
    }).overrideGuard(CustomerTokenGuard).useValue(customerGuard).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => app.close());
  afterEach(() => jest.clearAllMocks());

  it('validates the public WeChat login request instead of accepting an openid-shaped payload', async () => {
    await request(app.getHttpServer()).post('/mall/auth/wechat').send({ openid: 'forged-openid' }).expect(400);

    service.wechatLogin.mockResolvedValue({ token: 'customer-token', refreshToken: 'customer-refresh' });
    await request(app.getHttpServer()).post('/mall/auth/wechat').send({ code: 'short-lived-code', ignored: 'removed' })
      .expect(201)
      .expect({ token: 'customer-token', refreshToken: 'customer-refresh' });
    expect(service.wechatLogin).toHaveBeenCalledWith({ code: 'short-lived-code' });
  });

  it('takes customer identity from the guard and transforms checkout ids', async () => {
    service.checkout.mockResolvedValue({ id: 99 });

    await request(app.getHttpServer()).post('/mall/checkout').send({ addressId: '8', couponReceiveId: '9', remark: '送货' })
      .expect(201)
      .expect({ id: 99 });
    expect(service.checkout).toHaveBeenCalledWith(20, { addressId: 8, couponReceiveId: 9, remark: '送货' });
  });

  it('rejects unknown payment methods and forwards supported methods', async () => {
    await request(app.getHttpServer()).post('/mall/orders/10/pay').send({ method: 'CASH' }).expect(400);

    service.payOrder.mockResolvedValue({ payment: { id: 40 }, payParameters: null });
    await request(app.getHttpServer()).post('/mall/orders/10/pay').send({ method: 'BALANCE' }).expect(201);
    expect(service.payOrder).toHaveBeenCalledWith(20, 10, { method: 'BALANCE' });
  });
});
