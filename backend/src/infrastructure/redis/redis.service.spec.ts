import { RedisService } from './redis.service';

describe('RedisService key namespaces', () => {
  let service: RedisService;
  let client: {
    set: jest.Mock;
    get: jest.Mock;
    del: jest.Mock;
    incr: jest.Mock;
    expire: jest.Mock;
    ttl: jest.Mock;
  };

  beforeEach(() => {
    service = new RedisService();
    client = {
      set: jest.fn(),
      get: jest.fn(),
      del: jest.fn(),
      incr: jest.fn(),
      expire: jest.fn(),
      ttl: jest.fn(),
    };
    (service as any).client = client;
  });

  it('prefixes tenant, platform and global keys explicitly', () => {
    expect(service.forTenant(12).key('dictionary:status')).toBe(
      'tenant:12:dictionary:status',
    );
    expect(service.forPlatform().key('menu:catalog')).toBe('platform:menu:catalog');
    expect(service.forGlobal().key('crypto:public-key')).toBe('global:crypto:public-key');
  });

  it('applies the tenant prefix to scoped Redis operations', async () => {
    await service.forTenant(12).set('login:lock:user:admin', '1', 60);

    expect(client.set).toHaveBeenCalledWith(
      'tenant:12:login:lock:user:admin',
      '1',
      { EX: 60 },
    );
  });

  it('uses the same namespace for tenant token keys', async () => {
    await service.setToken(12, 7, 'token-value', 60, 'access');

    expect(client.set).toHaveBeenCalledWith(
      'tenant:12:token:access:7',
      'token-value',
      { EX: 60 },
    );
  });

  it('rejects invalid tenant ids and malformed relative keys', () => {
    expect(() => service.forTenant(0)).toThrow('tenantId 必须是正整数');
    expect(() => service.forTenant(1).key('')).toThrow('Redis key 必须是非空');
    expect(() => service.forTenant(1).key(':bad')).toThrow('Redis key 必须是非空');
  });
});
