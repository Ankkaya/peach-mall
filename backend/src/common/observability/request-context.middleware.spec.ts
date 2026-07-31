import { RequestContextMiddleware } from './request-context.middleware';
import { RequestContextService } from './request-context.service';
import { trace } from '@opentelemetry/api';

describe('RequestContextMiddleware', () => {
  it('creates an anonymous request context and returns its request ID', () => {
    const service = new RequestContextService();
    const middleware = new RequestContextMiddleware(service);
    const response = { setHeader: jest.fn() };
    let contextDuringRequest: unknown;

    middleware.use(
      { headers: {} } as any,
      response as any,
      () => {
        contextDuringRequest = service.get();
      },
    );

    expect(contextDuringRequest).toEqual(expect.objectContaining({
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      actorDomain: 'ANONYMOUS',
      application: 'platform-template-backend',
    }));
    expect(response.setHeader).toHaveBeenCalledWith('X-Request-Id', expect.any(String));
    expect(service.get()).toBeUndefined();
  });

  it('accepts a valid incoming request ID and exposes it on the request', () => {
    const service = new RequestContextService();
    const middleware = new RequestContextMiddleware(service);
    const request = {
      headers: { 'x-request-id': 'edge.request:123_ABC' },
    } as any;
    const response = { setHeader: jest.fn() };

    middleware.use(request, response as any, () => {
      expect(service.get()?.requestId).toBe('edge.request:123_ABC');
    });

    expect(request.requestId).toBe('edge.request:123_ABC');
    expect(response.setHeader).toHaveBeenCalledWith('X-Request-Id', 'edge.request:123_ABC');
  });

  it('continues when a telemetry span rejects the request ID attribute', () => {
    const getSpan = jest.spyOn(trace, 'getSpan').mockReturnValue({
      spanContext: () => ({
        traceId: '0123456789abcdef0123456789abcdef',
        spanId: '0123456789abcdef',
        traceFlags: 1,
      }),
      setAttribute: () => { throw new Error('exporter failed'); },
    } as any);
    const middleware = new RequestContextMiddleware(new RequestContextService());
    const next = jest.fn();
    const response = { setHeader: jest.fn() };

    expect(() => middleware.use(
      { headers: { 'x-request-id': 'request-safe' } } as any,
      response as any,
      next,
    )).not.toThrow();
    expect(response.setHeader).toHaveBeenCalledWith('X-Request-Id', 'request-safe');
    expect(next).toHaveBeenCalledTimes(1);
    getSpan.mockRestore();
  });

  it.each([
    'contains spaces',
    'line\nbreak',
    `${'a'.repeat(129)}`,
  ])('replaces an invalid incoming request ID: %p', (incomingRequestId) => {
    const service = new RequestContextService();
    const middleware = new RequestContextMiddleware(service);
    let generatedRequestId: string | undefined;

    middleware.use(
      { headers: { 'x-request-id': incomingRequestId } } as any,
      { setHeader: jest.fn() } as any,
      () => {
        generatedRequestId = service.get()?.requestId;
      },
    );

    expect(generatedRequestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(generatedRequestId).not.toBe(incomingRequestId);
  });
});
