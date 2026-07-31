import { ApiAccessPartitionService } from './api-access-partition.service';

describe('ApiAccessPartitionService', () => {
  it('moves matching default-partition rows before creating the month partition', async () => {
    const calls: string[] = [];
    const prisma = { $executeRawUnsafe: jest.fn(async (sql: string) => { calls.push(sql); return 1; }) };
    const service = new ApiAccessPartitionService(prisma as any);
    await service.ensureMonth(new Date('2026-09-15T00:00:00Z'));

    expect(calls.join('\n')).toContain('ApiAccessLog_default_stage_2026_09');
    expect(calls.findIndex((sql) => sql.includes('DETACH PARTITION')))
      .toBeLessThan(calls.findIndex((sql) => sql.includes('CREATE TABLE "ApiAccessLog_2026_09" PARTITION')));
    expect(calls.findIndex((sql) => sql.includes('CREATE TABLE "ApiAccessLog_2026_09" PARTITION')))
      .toBeLessThan(calls.findIndex((sql) => sql.includes('INSERT INTO "ApiAccessLog"')));
  });

  it('rejects dates that cannot produce a strictly allowlisted partition identifier', async () => {
    const service = new ApiAccessPartitionService({ $executeRawUnsafe: jest.fn() } as any);
    await expect(service.ensureMonth(new Date('invalid'))).rejects.toThrow('分区月份无效');
  });
});
