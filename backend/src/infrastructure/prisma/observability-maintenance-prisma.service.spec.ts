import { ObservabilityMaintenancePrismaService } from './observability-maintenance-prisma.service';

describe('ObservabilityMaintenancePrismaService partition API', () => {
  function setup(partitions: Array<{ name: string }> = [{ name: 'ApiAccessLog_default' }]) {
    const calls: string[] = [];
    const transaction = {
      $executeRawUnsafe: jest.fn(async (sql: string) => { calls.push(sql); return 1; }),
    };
    const prisma = {
      $queryRawUnsafe: jest.fn().mockResolvedValue(partitions),
      $transaction: jest.fn(async (callback) => callback(transaction)),
      $executeRawUnsafe: jest.fn(async (sql: string) => { calls.push(sql); return 1; }),
    };
    return { service: new ObservabilityMaintenancePrismaService(prisma as any), prisma, calls };
  }

  it('internally generates allowlisted staging SQL and migrates default rows before month creation', async () => {
    const { service, calls } = setup();
    await service.ensureApiAccessPartitionMonth(new Date('2026-09-01T00:00:00Z'));
    expect(calls.join('\n')).toContain('ApiAccessLog_default_stage_2026_09');
    expect(calls.findIndex((sql) => sql.includes('DETACH PARTITION')))
      .toBeLessThan(calls.findIndex((sql) => sql.includes('CREATE TABLE "ApiAccessLog_2026_09" PARTITION')));
    expect(calls.findIndex((sql) => sql.includes('CREATE TABLE "ApiAccessLog_2026_09" PARTITION')))
      .toBeLessThan(calls.findIndex((sql) => sql.includes('INSERT INTO "ApiAccessLog"')));
  });

  it('rejects invalid dates and malicious attached partition identifiers without executing SQL', async () => {
    const invalid = setup();
    await expect(invalid.service.ensureApiAccessPartitionMonth(new Date('invalid')))
      .rejects.toThrow('分区月份无效');
    expect(invalid.prisma.$transaction).not.toHaveBeenCalled();

    const malicious = setup([{ name: 'ApiAccessLog_2026_01;DROP_TABLE' }]);
    await expect(malicious.service.dropExpiredApiAccessPartitions(new Date('2026-07-01')))
      .rejects.toThrow('数据库包含非法 API 访问日志分区标识');
    expect(malicious.prisma.$executeRawUnsafe).not.toHaveBeenCalled();
  });

  it('does not expose arbitrary raw SQL execution methods to domain services', () => {
    const { service } = setup();
    expect((service as any).executeRaw).toBeUndefined();
    expect((service as any).executePartitionTransaction).toBeUndefined();
  });
});
