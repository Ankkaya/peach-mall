import { TenantMiddleware } from './tenant.middleware';

describe('TenantMiddleware trusted public tenant resolution', () => {
  it('resolves a WeChat AppID through TenantLookupService when no mutable numeric header exists', async () => {
    const context: any = { parseHeader: jest.fn(() => undefined), run: jest.fn((_ctx, next) => next()) };
    const config: any = { isMulti: jest.fn(() => true), resolveTenantId: jest.fn((id) => id) };
    const lookup = { resolveWechatAppTenantId: jest.fn().mockResolvedValue(42) };
    const moduleRef: any = { get: jest.fn(() => lookup) };
    const middleware = new TenantMiddleware(context, config, moduleRef);
    const next = jest.fn();
    await middleware.use({ path: '/mall/products', headers: { 'x-wechat-appid': 'wx-app' } }, {}, next);
    expect(lookup.resolveWechatAppTenantId).toHaveBeenCalledWith('wx-app');
    expect(context.run).toHaveBeenCalledWith({ tenantId: 42 }, next);
  });

  it('leaves callback tenant resolution to the callback controller', async () => {
    const context: any = { parseHeader: jest.fn(), run: jest.fn() };
    const config: any = { isMulti: jest.fn(() => true), resolveTenantId: jest.fn() };
    const moduleRef: any = { get: jest.fn() };
    const middleware = new TenantMiddleware(context, config, moduleRef);
    const next = jest.fn();
    await middleware.use({ path: '/mall-callbacks/recharges/token' }, {}, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(moduleRef.get).not.toHaveBeenCalled();
  });

  it('resolves a public tenant code without exposing the numeric tenant ID', async () => {
    const context: any = { parseHeader: jest.fn(() => undefined), run: jest.fn((_ctx, next) => next()) };
    const config: any = { isMulti: jest.fn(() => true), resolveTenantId: jest.fn((id) => id) };
    const lookup = { resolveActiveTenantId: jest.fn().mockResolvedValue(7) };
    const moduleRef: any = { get: jest.fn(() => lookup) };
    const middleware = new TenantMiddleware(context, config, moduleRef);
    const next = jest.fn();

    await middleware.use({ path: '/mall/products', headers: { 'x-tenant-code': 'shop-a' } }, {}, next);

    expect(lookup.resolveActiveTenantId).toHaveBeenCalledWith('shop-a');
    expect(context.run).toHaveBeenCalledWith({ tenantId: 7 }, next);
  });
});
