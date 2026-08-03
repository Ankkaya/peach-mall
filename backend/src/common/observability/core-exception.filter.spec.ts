import { CoreExceptionFilter } from './core-exception.filter';

function host(request: any, response: any) {
  return {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
  } as any;
}

describe('CoreExceptionFilter', () => {
  it('returns a safe response and emits one structured error without persistence dependencies', async () => {
    const requestContext = {
      get: jest.fn(() => ({ requestId: 'request-basic-1', traceId: 'trace-basic-1' })),
    };
    const logger = { error: jest.fn() };
    const response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    const filter = new CoreExceptionFilter(requestContext as any, logger as any);

    await filter.catch(
      new Error('database detail'),
      host({ method: 'GET', originalUrl: '/users' }, response),
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      code: 500,
      message: '服务器内部错误',
      requestId: 'request-basic-1',
    }));
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({
      event: 'api_error',
      message: 'database detail',
      requestId: 'request-basic-1',
    }));
  });
});
