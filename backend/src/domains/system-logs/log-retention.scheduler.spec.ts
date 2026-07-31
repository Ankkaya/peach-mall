import { LogRetentionScheduler } from './log-retention.scheduler';

describe('LogRetentionScheduler', () => {
  function setup() {
    const lock = { key: 'global:lock:log-retention', token: '00000000-0000-4000-8000-000000000001' };
    const redis = {
      acquireLock: jest.fn().mockResolvedValue(lock),
      renewLock: jest.fn().mockResolvedValue(true),
      releaseLock: jest.fn().mockResolvedValue(true),
    };
    const retention = { run: jest.fn().mockResolvedValue({ deletedCount: 1 }) };
    const jobs = { run: jest.fn(async (_name, _trigger, handler) => handler()) };
    const alerts = { ingest: jest.fn().mockResolvedValue({}) };
    const logger = { error: jest.fn() };
    const exports = { processPending: jest.fn().mockResolvedValue(0) };
    return {
      scheduler: new LogRetentionScheduler(
        redis as any, retention as any, jobs as any, alerts as any, logger as any, exports as any,
      ),
      redis, retention, jobs, alerts, exports,
    };
  }

  it('runs daily retention only while holding and finally releasing the owner lock', async () => {
    const { scheduler, redis, retention, jobs } = setup();
    await scheduler.runDaily();
    expect(redis.acquireLock).toHaveBeenCalledWith('global:lock:log-retention', 600_000);
    expect(jobs.run).toHaveBeenCalledWith('log-retention', 'SCHEDULED', expect.any(Function), { actorDomain: 'SYSTEM' });
    expect(retention.run).toHaveBeenCalledTimes(1);
    expect(redis.releaseLock).toHaveBeenCalledWith(expect.objectContaining({ token: expect.any(String) }));
  });

  it('does no work when another replica owns the retention lock', async () => {
    const { scheduler, redis, retention } = setup();
    redis.acquireLock.mockResolvedValueOnce(null);
    await scheduler.runDaily();
    expect(retention.run).not.toHaveBeenCalled();
    expect(redis.releaseLock).not.toHaveBeenCalled();
  });

  it('records an alert and still releases the lock after retention fails', async () => {
    const { scheduler, retention, alerts, redis } = setup();
    retention.run.mockRejectedValueOnce(new Error('archive unavailable'));
    await expect(scheduler.runDaily()).rejects.toThrow('archive unavailable');
    expect(alerts.ingest).toHaveBeenCalledWith(expect.objectContaining({
      actorDomain: 'SYSTEM', ruleName: 'log-retention-failed', lifecycle: 'FIRING',
    }));
    expect(redis.releaseLock).toHaveBeenCalled();
  });

  it('serializes pending export recovery with a separate owner lock', async () => {
    const { scheduler, redis, exports } = setup();
    await scheduler.runPendingExports();
    expect(redis.acquireLock).toHaveBeenCalledWith('global:lock:log-archive', 50_000);
    expect(exports.processPending).toHaveBeenCalledWith(10);
    expect(redis.releaseLock).toHaveBeenCalled();
  });
});
