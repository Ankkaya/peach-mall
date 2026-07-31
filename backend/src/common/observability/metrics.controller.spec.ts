import { ForbiddenException } from '@nestjs/common';
import {
  EXCLUDE_ACCESS_LOG_KEY,
  EXCLUDE_AUDIT_LOG_KEY,
  MetricsController,
} from './metrics.controller';

describe('MetricsController', () => {
  const originalToken = process.env.INTERNAL_METRICS_TOKEN;

  afterEach(() => {
    if (originalToken === undefined) {
      delete process.env.INTERNAL_METRICS_TOKEN;
    } else {
      process.env.INTERNAL_METRICS_TOKEN = originalToken;
    }
  });

  function createController() {
    const metrics = {
      contentType: 'text/plain; version=0.0.4; charset=utf-8',
      metrics: jest.fn().mockResolvedValue('# metrics'),
    };
    return {
      controller: new MetricsController(metrics as any),
      metrics,
    };
  }

  function response() {
    return {
      setHeader: jest.fn(),
      send: jest.fn(),
    };
  }

  it('allows a direct request from the internal Docker network', async () => {
    const { controller } = createController();
    const res = response();

    await controller.getMetrics({
      socket: { remoteAddress: '172.18.0.12' },
      headers: {},
    } as any, res as any);

    expect(res.send).toHaveBeenCalledWith('# metrics');
  });

  it('requires a valid token when a request arrived through a proxy', async () => {
    process.env.INTERNAL_METRICS_TOKEN = 'metrics-token-at-least-32-characters';
    const { controller } = createController();
    const res = response();
    const request = {
      socket: { remoteAddress: '172.18.0.2' },
      headers: { 'x-forwarded-for': '203.0.113.9' },
    };

    await expect(controller.getMetrics(request as any, res as any))
      .rejects.toBeInstanceOf(ForbiddenException);

    request.headers['x-internal-metrics-token'] = 'metrics-token-at-least-32-characters';
    await expect(controller.getMetrics(request as any, res as any)).resolves.toBeUndefined();
  });

  it('rejects an external direct request without a configured token', async () => {
    delete process.env.INTERNAL_METRICS_TOKEN;
    const { controller } = createController();

    await expect(controller.getMetrics({
      socket: { remoteAddress: '203.0.113.9' },
      headers: {},
    } as any, response() as any)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('does not accept a weak configured proxy token', async () => {
    process.env.INTERNAL_METRICS_TOKEN = 'weak-token';
    const { controller } = createController();

    await expect(controller.getMetrics({
      socket: { remoteAddress: '172.18.0.2' },
      headers: {
        'x-forwarded-for': '203.0.113.9',
        'x-internal-metrics-token': 'weak-token',
      },
    } as any, response() as any)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('is explicitly excluded from access and audit pipelines', () => {
    expect(Reflect.getMetadata(EXCLUDE_ACCESS_LOG_KEY, MetricsController)).toBe(true);
    expect(Reflect.getMetadata(EXCLUDE_AUDIT_LOG_KEY, MetricsController)).toBe(true);
  });
});
