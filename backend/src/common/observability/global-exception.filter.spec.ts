import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { GlobalExceptionFilter, fingerprintException } from './global-exception.filter';

function host(request: any, response: any) {
  return {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
  } as any;
}

describe('GlobalExceptionFilter', () => {
  const errors = { record: jest.fn().mockResolvedValue(undefined) };
  const metrics = { recordError: jest.fn() };
  const logger = { error: jest.fn() };
  const requestContext = {
    get: jest.fn(() => ({ requestId: 'request-1', traceId: 'trace-1', actorDomain: 'TENANT', tenantId: 7 })),
  };
  let response: any;

  beforeEach(() => {
    jest.clearAllMocks();
    response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
  });

  it('persists a bounded stack and hides an unknown 500 behind a Chinese message', async () => {
    const filter = new GlobalExceptionFilter(errors as any, requestContext as any, metrics as any, logger as any);
    const exception = new Error('boom');
    exception.stack = 'Error: boom\n    at run (/app/src/jobs/run.ts:10:2)\n    at next (/app/node_modules/rxjs/x.js:2:1)';

    await filter.catch(exception, host({ method: 'GET', originalUrl: '/jobs/1', user: { userId: 9 } }, response));

    expect(errors.record).toHaveBeenCalledWith(expect.objectContaining({
      requestId: 'request-1',
      fingerprint: createHash('sha256').update('Error\nat run (/app/src/jobs/run.ts:10:2)').digest('hex'),
      exceptionClass: 'Error',
      exceptionStack: expect.stringContaining('Error: boom'),
      statusCode: 500,
    }));
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      code: 500,
      message: '服务器内部错误',
      requestId: 'request-1',
    }));
    expect(JSON.stringify(response.json.mock.calls)).not.toContain('run.ts');
  });

  it('preserves all 4xx validation information', async () => {
    const filter = new GlobalExceptionFilter(errors as any, requestContext as any, metrics as any, logger as any);
    await filter.catch(
      new BadRequestException({ message: ['名称不能为空', '页码无效'] }),
      host({ method: 'POST', url: '/users' }, response),
    );
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      code: 400,
      message: '名称不能为空；页码无效',
    }));
  });

  it('keeps the response when persistence, metrics and logger all fail', async () => {
    errors.record.mockRejectedValueOnce(new Error('db down'));
    metrics.recordError.mockImplementationOnce(() => { throw new Error('metrics down'); });
    logger.error.mockImplementation(() => { throw new Error('logger down'); });
    const filter = new GlobalExceptionFilter(errors as any, requestContext as any, metrics as any, logger as any);

    await expect(filter.catch(new Error('boom'), host({ method: 'GET', url: '/x' }, response)))
      .resolves.toBeUndefined();
    expect(response.status).toHaveBeenCalledWith(500);
  });

  it('uses class plus first application frame for stable fingerprints', () => {
    const stack = 'CustomError: x\n    at internal (node:internal/x:1:1)\n    at app (/srv/app/src/a.ts:2:3)';
    expect(fingerprintException('CustomError', stack)).toBe(
      createHash('sha256').update('CustomError\nat app (/srv/app/src/a.ts:2:3)').digest('hex'),
    );
  });
});
