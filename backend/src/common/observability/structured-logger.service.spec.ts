const mockPinoLog = jest.fn();

jest.mock('pino', () => {
  const factory = jest.fn(() => ({
    info: mockPinoLog,
    error: mockPinoLog,
    warn: mockPinoLog,
    debug: mockPinoLog,
    trace: mockPinoLog,
    fatal: mockPinoLog,
  }));
  Object.assign(factory, {
    stdTimeFunctions: { isoTime: jest.fn() },
  });
  return { __esModule: true, default: factory };
});

import { RequestContextService } from './request-context.service';
import { SensitiveDataSanitizer } from './sensitive-data-sanitizer';
import { StructuredLoggerService } from './structured-logger.service';

describe('StructuredLoggerService', () => {
  beforeEach(() => {
    mockPinoLog.mockClear();
  });

  it('emits request context and sanitizes fields and secret string patterns', () => {
    const requestContext = new RequestContextService();
    const logger = new StructuredLoggerService(requestContext, new SensitiveDataSanitizer());
    const bearerToken = ['canary', 'token'].join('-');
    const password = ['canary', 'password'].join('-');
    const jwt = [
      'eyJhbGciOiJIUzI1NiJ9',
      'eyJzdWIiOiIxMjM0NTY3ODkwIn0',
      'c2lnbmF0dXJlLXZhbHVl',
    ].join('.');
    const privateKey = [
      '-----BEGIN PRIVATE KEY-----',
      ['canary', 'private', 'material'].join('-'),
      '-----END PRIVATE KEY-----',
    ].join('\n');

    requestContext.run({
      requestId: 'request-123',
      traceId: 'trace-456',
      actorDomain: 'TENANT',
      tenantId: 7,
      userId: 9,
      application: 'platform-template-backend',
      environment: 'test',
      version: '1.0.0',
      instanceId: 'jest',
    }, () => {
      logger.log(`request failed with Bearer ${bearerToken}`, {
        password,
        detail: `Bearer ${bearerToken}`,
        sessionValue: jwt,
        diagnostic: privateKey,
        safe: 'visible',
      });
    });

    expect(mockPinoLog).toHaveBeenCalledTimes(1);
    const [fields, message] = mockPinoLog.mock.calls[0];
    const json = JSON.stringify({ fields, message });

    expect(fields).toEqual(expect.objectContaining({
      requestId: 'request-123',
      traceId: 'trace-456',
      actorDomain: 'TENANT',
      tenantId: 7,
      userId: 9,
    }));
    expect(message).toBe('request failed with Bearer [REDACTED]');
    expect(fields.parameters).toEqual([{
      password: '[REDACTED]',
      detail: 'Bearer [REDACTED]',
      sessionValue: '[REDACTED JWT]',
      diagnostic: '[REDACTED PRIVATE KEY]',
      safe: 'visible',
    }]);
    expect(json).not.toContain(bearerToken);
    expect(json).not.toContain(password);
    expect(json).not.toContain(jwt);
    expect(json).not.toContain('BEGIN PRIVATE KEY');
  });
});
