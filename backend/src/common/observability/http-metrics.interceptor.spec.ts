import { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of, throwError } from 'rxjs';
import { HttpMetricsInterceptor } from './http-metrics.interceptor';

describe('HttpMetricsInterceptor', () => {
  function createLogger(implementation?: () => void) {
    return {
      warn: jest.fn(implementation),
    };
  }

  function createContext(request: any, response: any): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
      getHandler: () => function handler() {},
      getClass: () => class TestController {},
    } as any;
  }

  it('records the matched route template rather than the raw URL', async () => {
    const metrics = { observeHttp: jest.fn() };
    const interceptor = new HttpMetricsInterceptor(
      metrics as any,
      new Reflector(),
      createLogger() as any,
    );
    const context = createContext({
      method: 'GET',
      originalUrl: '/users/42?requestId=secret',
      baseUrl: '/users',
      route: { path: '/:id' },
    }, { statusCode: 200 });

    await lastValueFrom(interceptor.intercept(context, { handle: () => of('ok') } as CallHandler));

    expect(metrics.observeHttp).toHaveBeenCalledWith(expect.objectContaining({
      method: 'GET',
      route: '/users/:id',
      statusCode: 200,
    }));
    expect(metrics.observeHttp.mock.calls[0][0]).not.toEqual(expect.objectContaining({
      route: expect.stringContaining('42'),
    }));
  });

  it('records an unknown exception as status 500', async () => {
    const metrics = { observeHttp: jest.fn() };
    const interceptor = new HttpMetricsInterceptor(
      metrics as any,
      new Reflector(),
      createLogger() as any,
    );
    const context = createContext({
      method: 'POST',
      route: { path: '/jobs/:id' },
    }, { statusCode: 201 });

    await expect(lastValueFrom(interceptor.intercept(context, {
      handle: () => throwError(() => new Error('boom')),
    } as CallHandler))).rejects.toThrow('boom');

    expect(metrics.observeHttp).toHaveBeenCalledWith(expect.objectContaining({
      statusCode: 500,
    }));
  });

  it('does not observe the Prometheus scrape endpoint', async () => {
    const metrics = { observeHttp: jest.fn() };
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(true),
    };
    const interceptor = new HttpMetricsInterceptor(
      metrics as any,
      reflector as any,
      createLogger() as any,
    );

    await lastValueFrom(interceptor.intercept(
      createContext({ method: 'GET', route: { path: '/metrics' } }, { statusCode: 200 }),
      { handle: () => of('# metrics') } as CallHandler,
    ));

    expect(metrics.observeHttp).not.toHaveBeenCalled();
  });

  it('preserves a successful business result when metrics and logging both fail', async () => {
    const metricsError = new Error('metrics backend private detail');
    const metrics = {
      observeHttp: jest.fn(() => {
        throw metricsError;
      }),
    };
    const logger = createLogger(() => {
      throw new Error('logger unavailable');
    });
    const interceptor = new HttpMetricsInterceptor(
      metrics as any,
      new Reflector(),
      logger as any,
    );

    await expect(lastValueFrom(interceptor.intercept(
      createContext({ method: 'GET', route: { path: '/users/:id' } }, { statusCode: 200 }),
      { handle: () => of('business-result') } as CallHandler,
    ))).resolves.toBe('business-result');

    expect(logger.warn).toHaveBeenCalledWith(
      'HTTP 指标记录失败',
      { errorClass: 'METRICS_OBSERVATION_ERROR' },
    );
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(metricsError.message);
  });

  it('preserves the original business error when metrics and logging both fail', async () => {
    const businessError = new Error('original business error');
    const metrics = {
      observeHttp: jest.fn(() => {
        throw new Error('metrics unavailable');
      }),
    };
    const interceptor = new HttpMetricsInterceptor(
      metrics as any,
      new Reflector(),
      createLogger(() => {
        throw new Error('logger unavailable');
      }) as any,
    );

    await expect(lastValueFrom(interceptor.intercept(
      createContext({ method: 'POST', route: { path: '/users' } }, { statusCode: 201 }),
      { handle: () => throwError(() => businessError) } as CallHandler,
    ))).rejects.toBe(businessError);
  });
});
