import { JobExecutionLogService } from './job-execution-log.service';

describe('JobExecutionLogService', () => {
  const delegate = {
    create: jest.fn().mockResolvedValue({ id: 11 }),
    update: jest.fn().mockResolvedValue({ id: 11 }),
  };
  const tenantPrisma = { jobExecutionLog: delegate };
  const platformPrisma = { jobExecutionLog: { create: jest.fn(), update: jest.fn() } };
  const tenantContext = { getTenantId: jest.fn(() => 7) };
  const requestContext = { get: jest.fn(() => ({ requestId: 'r1', traceId: 't1', userId: 9 })) };
  const sanitizer = { sanitize: jest.fn((value) => value) };
  const metrics = { recordJob: jest.fn() };
  const logger = { error: jest.fn() };

  beforeEach(() => jest.clearAllMocks());

  function service() {
    return new JobExecutionLogService(
      tenantPrisma as any,
      platformPrisma as any,
      tenantContext as any,
      requestContext as any,
      sanitizer as any,
      metrics as any,
      logger as any,
    );
  }

  it('records RUNNING then success, attempt, summary and duration while preserving result identity', async () => {
    const result = { imported: 3 };
    const returned = await service().run('import_users', 'MANUAL', async () => result, { attempt: 2 });

    expect(returned).toBe(result);
    expect(delegate.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: 7, jobName: 'import_users', trigger: 'MANUAL', status: 'RUNNING', attempt: 2,
    }) });
    expect(delegate.update).toHaveBeenCalledWith({
      where: { id: 11 },
      data: expect.objectContaining({ status: 'SUCCEEDED', result: { imported: 3 }, duration: expect.any(Number) }),
    });
    expect(metrics.recordJob).toHaveBeenCalledWith({ jobName: 'import_users', success: true });
  });

  it('records failure but rethrows the exact original exception', async () => {
    const original = new Error('job failed');
    await expect(service().run('archive_logs', 'SCHEDULED', async () => { throw original; }))
      .rejects.toBe(original);
    expect(delegate.update).toHaveBeenCalledWith({
      where: { id: 11 },
      data: expect.objectContaining({ status: 'FAILED', error: expect.stringContaining('job failed') }),
    });
    expect(metrics.recordJob).toHaveBeenCalledWith({ jobName: 'archive_logs', success: false });
  });

  it('keeps the handler result/exception when logging and metrics fail', async () => {
    delegate.create.mockRejectedValueOnce(new Error('db down'));
    metrics.recordJob.mockImplementation(() => { throw new Error('metric down'); });
    const result = await service().run('cleanup_logs', 'SCHEDULED', async () => 42);
    expect(result).toBe(42);

    delegate.create.mockRejectedValueOnce(new Error('db down'));
    const original = new Error('original');
    await expect(service().run('cleanup_logs', 'RETRY', async () => { throw original; }))
      .rejects.toBe(original);
  });
});
