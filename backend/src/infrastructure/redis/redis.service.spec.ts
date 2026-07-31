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
    eval: jest.Mock;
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
      eval: jest.fn(),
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

  it('acquires owner-token locks and only renews or releases the current owner', async () => {
    client.set.mockResolvedValueOnce('OK').mockResolvedValueOnce(null);
    client.eval.mockResolvedValue(1);

    const lock = await service.acquireLock('global:lock:log-retention', 30_000);
    expect(lock?.token).toMatch(/^[0-9a-f-]{36}$/);
    expect(client.set).toHaveBeenCalledWith(
      'global:lock:log-retention',
      lock?.token,
      { PX: 30_000, NX: true },
    );
    await expect(service.acquireLock('global:lock:log-retention', 30_000)).resolves.toBeNull();

    await expect(service.renewLock(lock!, 30_000)).resolves.toBe(true);
    await expect(service.releaseLock(lock!)).resolves.toBe(true);
    expect(client.eval.mock.calls[0][0]).toContain("redis.call('get', KEYS[1])");
    expect(client.eval.mock.calls[1][0]).toContain("redis.call('del', KEYS[1])");
    expect(client.eval.mock.calls[1][1]).toEqual({ keys: [lock!.key], arguments: [lock!.token] });
  });

  it('rejects locks outside the internal allowlisted namespace', async () => {
    await expect(service.acquireLock('tenant:1:user-input', 30_000)).rejects.toThrow(
      '分布式锁 key 无效',
    );
  });

  it('uses a unique owner token for every successful acquisition', async () => {
    client.set.mockResolvedValue('OK');
    const first = await service.acquireLock('global:lock:log-archive', 30_000);
    const second = await service.acquireLock('global:lock:log-archive', 30_000);
    expect(first?.token).not.toBe(second?.token);
  });

  it('uses millisecond PX TTL and rejects renew/release from a non-owner', async () => {
    client.set.mockResolvedValue('OK');
    client.eval.mockResolvedValue(0);
    const lock = await service.acquireLock('global:lock:api-access-partition', 1_234);
    expect(client.set).toHaveBeenCalledWith(
      'global:lock:api-access-partition', lock?.token, { PX: 1_234, NX: true },
    );
    await expect(service.renewLock(lock!, 2_345)).resolves.toBe(false);
    await expect(service.releaseLock(lock!)).resolves.toBe(false);
  });
});
