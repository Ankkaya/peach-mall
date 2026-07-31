import { LoginThrottleService } from './login-throttle.service';

describe('LoginThrottleService security lifecycle', () => {
  function createService() {
    const values = new Map<string, string>();
    const counters = new Map<string, number>();
    const scopedRedis = {
      get: jest.fn(async (key: string) => values.get(key) ?? null),
      set: jest.fn(async (key: string, value: string) => { values.set(key, value); }),
      del: jest.fn(async (key: string) => { values.delete(key); counters.delete(key); }),
      incr: jest.fn(async (key: string) => {
        const next = (counters.get(key) || 0) + 1;
        counters.set(key, next);
        return next;
      }),
      expire: jest.fn().mockResolvedValue(undefined),
      ttl: jest.fn(async (key: string) => values.has(key) ? 900 : 0),
    };
    const redis = { forTenant: jest.fn().mockReturnValue(scopedRedis) };
    const tenantContext = { requireTenantId: jest.fn().mockReturnValue(7) };
    const service = new LoginThrottleService(redis as any, tenantContext as any);
    return { service, redis, scopedRedis, values };
  }

  it('marks the exact threshold as a new lock and retains bounded unlock history', async () => {
    const { service, scopedRedis, values } = createService();

    for (let count = 1; count <= 5; count += 1) {
      await expect(service.recordFailure('Admin', '203.0.113.8')).resolves.toBe(count);
    }

    expect(service.didTriggerLock(4)).toBe(false);
    expect(service.didTriggerLock(5)).toBe(true);
    expect(service.didTriggerLock(6)).toBe(false);
    expect(scopedRedis.set).toHaveBeenCalledWith(
      'login:lock-history:user:admin',
      '1',
      24 * 60 * 60,
    );
    expect(values.get('login:lock-history:user:admin')).toBe('1');
  });

  it('reports one unlock after successful authentication clears lock history', async () => {
    const { service, values } = createService();
    values.set('login:lock-history:user:admin', '1');

    await expect(service.reset('admin', '203.0.113.8')).resolves.toBe(true);
    await expect(service.reset('admin', '203.0.113.8')).resolves.toBe(false);
    expect(values.has('login:lock-history:user:admin')).toBe(false);
  });
});
