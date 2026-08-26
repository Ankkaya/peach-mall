import { ServiceUnavailableException } from '@nestjs/common';
import { AppController } from './app.controller';

describe('AppController', () => {
  function createController() {
    const prisma = { checkHealth: jest.fn().mockResolvedValue(undefined) };
    const redis = { checkHealth: jest.fn().mockResolvedValue(undefined) };
    const minio = { checkHealth: jest.fn().mockResolvedValue(undefined) };
    const controller = new AppController(
      { mode: 'multi', isMulti: () => true } as never,
      prisma as never,
      redis as never,
      minio as never,
    );
    return { controller, prisma, redis, minio };
  }

  it('keeps liveness independent from dependency readiness', () => {
    const { controller } = createController();
    expect(controller.health()).toMatchObject({ status: 'ok' });
  });

  it('reports readiness only when every dependency is healthy', async () => {
    const { controller, prisma, redis, minio } = createController();

    await expect(controller.readiness()).resolves.toMatchObject({
      status: 'ready',
      checks: { database: 'ok', redis: 'ok', minio: 'ok' },
    });
    expect(prisma.checkHealth).toHaveBeenCalledTimes(1);
    expect(redis.checkHealth).toHaveBeenCalledTimes(1);
    expect(minio.checkHealth).toHaveBeenCalledTimes(1);
  });

  it('fails readiness when a dependency is unavailable', async () => {
    const { controller, redis } = createController();
    redis.checkHealth.mockRejectedValue(new Error('redis unavailable'));

    await expect(controller.readiness()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
