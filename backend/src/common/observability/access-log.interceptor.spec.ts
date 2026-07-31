import { lastValueFrom, of, throwError } from 'rxjs';
import { AccessLogInterceptor, normalizeHttpRoute } from './access-log.interceptor';
import { SensitiveDataSanitizer } from './sensitive-data-sanitizer';

function httpContext(request: any, response: any = { statusCode: 200 }) {
  return {
    getType: () => 'http',
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as any;
}

describe('AccessLogInterceptor', () => {
  const accessLogs = { enqueue: jest.fn() };
  const sanitizer = { sanitize: jest.fn((value) => {
    const text = JSON.stringify(value).replace(/canary-token/g, '[REDACTED]');
    return JSON.parse(text);
  }) };
  const logger = { log: jest.fn(), warn: jest.fn() };
  const reflector = { getAllAndOverride: jest.fn(() => false) };
  const requestContext = {
    get: jest.fn(() => ({ requestId: 'request-1', traceId: 'trace-1' })),
  };

  beforeEach(() => jest.clearAllMocks());

  it('records only the compact database fields and sanitized structured event', async () => {
    const interceptor = new AccessLogInterceptor(
      accessLogs as any,
      requestContext as any,
      sanitizer as any,
      logger as any,
      reflector as any,
    );
    const request = {
      method: 'GET',
      baseUrl: '/users',
      route: { path: '/:id' },
      originalUrl: '/users/42?token=canary-token',
      ip: '127.0.0.1',
      headers: { 'user-agent': 'jest', authorization: 'Bearer canary-token' },
      query: { token: 'canary-token' },
      params: { id: '42' },
      body: { password: 'canary-token' },
      user: { userId: 9, username: 'admin' },
      tenantId: 7,
      requestId: 'request-1',
    };

    await lastValueFrom(interceptor.intercept(httpContext(request), { handle: () => of({ ok: true }) }));
    expect(accessLogs.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      requestId: 'request-1',
      traceId: 'trace-1',
      route: '/users/:id',
      method: 'GET',
      statusCode: 200,
      duration: expect.any(Number),
      tenantId: 7,
      userId: 9,
    }));
    const access = accessLogs.enqueue.mock.calls[0][0];
    expect(access).not.toHaveProperty('requestBody');
    expect(access).not.toHaveProperty('query');
    expect(access).not.toHaveProperty('responseBody');
    expect(JSON.stringify(logger.log.mock.calls)).not.toContain('canary-token');
  });

  it('records unknown failures as 500 without changing the original error', async () => {
    const interceptor = new AccessLogInterceptor(
      accessLogs as any,
      requestContext as any,
      sanitizer as any,
      logger as any,
      reflector as any,
    );
    const original = new Error('boom');

    await expect(lastValueFrom(interceptor.intercept(
      httpContext({ method: 'POST', route: { path: '/work' } }),
      { handle: () => throwError(() => original) },
    ))).rejects.toBe(original);
    expect(accessLogs.enqueue).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 500 }));
  });

  it.each([
    ['/api/log-exports', '/download/:jobId', '/api/log-exports/download/123'],
    ['/api/log-archives', '/download/:archiveId', '/api/log-archives/download/123'],
  ])('redacts the download authorization token from structured proxy access logs for %s', async (baseUrl, routePath, requestPath) => {
    const safeLogger = { log: jest.fn(), warn: jest.fn() };
    const interceptor = new AccessLogInterceptor(
      accessLogs as any,
      requestContext as any,
      new SensitiveDataSanitizer(),
      safeLogger as any,
      reflector as any,
    );
    const token = 'v1.encoded-payload.download-signature-canary';
    await lastValueFrom(interceptor.intercept(httpContext({
      method: 'GET',
      baseUrl,
      route: { path: routePath },
      originalUrl: `${requestPath}?token=${token}`,
      query: { token },
      params: { jobId: '123' },
      requestId: 'request-1',
    }), { handle: () => of('stream') }));

    expect(safeLogger.log).toHaveBeenCalledWith(expect.objectContaining({
      query: { token: '[REDACTED]' },
    }));
    expect(JSON.stringify(safeLogger.log.mock.calls)).not.toContain(token);
  });

  it.each([
    '/health',
    '/internal/metrics',
    '/api/docs',
    '/observability/faro',
    '/observability/frontend-errors',
    '/system-logs/errors/backend',
    '/platform/logs/errors',
  ])('excludes non-business endpoint %s', (path) => {
    const interceptor = new AccessLogInterceptor(
      accessLogs as any,
      requestContext as any,
      sanitizer as any,
      logger as any,
      reflector as any,
    );
    interceptor.intercept(httpContext({ method: 'GET', originalUrl: path }), {
      handle: () => of('ok'),
    }).subscribe();
    expect(accessLogs.enqueue).not.toHaveBeenCalled();
  });

  it('normalizes dynamic fallback routes without retaining raw ids', () => {
    expect(normalizeHttpRoute({ originalUrl: '/api/users/42/orders/550e8400-e29b-41d4-a716-446655440000?q=x' }))
      .toBe('/api/users/:id/orders/:id');
  });

  it.each([
    ['/api/files/upload', 'application/json'],
    ['/api/upload-records/42', 'application/json'],
    ['/api/imports', 'multipart/form-data; boundary=jest'],
  ])('omits file bodies from structured logs for %s (%s)', async (path, contentType) => {
    const safeLogger = { log: jest.fn(), warn: jest.fn() };
    const interceptor = new AccessLogInterceptor(
      accessLogs as any,
      requestContext as any,
      new SensitiveDataSanitizer(),
      safeLogger as any,
      reflector as any,
    );
    const rawFileCanary = 'file-body-canary-base64-AAECAwQ=';
    const signedUrlCanary = 'signed-url-canary-secret';
    const tokenCanary = 'params-token-canary-secret';

    await lastValueFrom(interceptor.intercept(httpContext({
      method: 'POST',
      originalUrl: path,
      headers: { 'content-type': contentType },
      body: { data: rawFileCanary },
      query: { signedUrl: `https://minio.invalid/object?signature=${signedUrlCanary}` },
      params: { token: tokenCanary },
      requestId: 'request-1',
    }), { handle: () => of({ accepted: true }) }));

    expect(accessLogs.enqueue).toHaveBeenCalledWith(expect.not.objectContaining({
      body: expect.anything(),
    }));
    expect(safeLogger.log).toHaveBeenCalledWith(expect.objectContaining({
      body: '[OMITTED FILE BODY]',
      query: { signedUrl: '[REDACTED]' },
      params: { token: '[REDACTED]' },
    }));
    const serialized = JSON.stringify(safeLogger.log.mock.calls);
    expect(serialized).not.toContain(rawFileCanary);
    expect(serialized).not.toContain(signedUrlCanary);
    expect(serialized).not.toContain(tokenCanary);
  });
});
