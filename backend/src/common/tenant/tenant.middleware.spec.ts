import { TenantMiddleware } from './tenant.middleware';

describe('TenantMiddleware', () => {
  it('uses the request header in multi mode', () => {
    const context = {
      parseHeader: jest.fn().mockReturnValue(7),
      run: jest.fn((_value, next) => next()),
    };
    const config = { isMulti: () => true, resolveTenantId: (value?: number) => value };
    const next = jest.fn();

    new TenantMiddleware(context as any, config as any).use({ headers: {}, tenantId: undefined }, {}, next);

    expect(context.run).toHaveBeenCalledWith({ tenantId: 7 }, next);
  });

  it('ignores request headers and injects the fixed tenant in single mode', () => {
    const context = {
      parseHeader: jest.fn(),
      run: jest.fn((_value, next) => next()),
    };
    const config = { isMulti: () => false, resolveTenantId: () => 12 };
    const req = { headers: { tenant_id: '99' }, tenantId: undefined as number | undefined };

    new TenantMiddleware(context as any, config as any).use(req, {}, jest.fn());

    expect(context.parseHeader).not.toHaveBeenCalled();
    expect(req.tenantId).toBe(12);
    expect(context.run).toHaveBeenCalledWith({ tenantId: 12 }, expect.any(Function));
  });
});
