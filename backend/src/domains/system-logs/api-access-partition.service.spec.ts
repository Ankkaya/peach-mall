import { ApiAccessPartitionService } from './api-access-partition.service';

describe('ApiAccessPartitionService', () => {
  it('moves matching default-partition rows before creating the month partition', async () => {
    const prisma = {
      ensureApiAccessPartitionMonth: jest.fn().mockResolvedValue(undefined),
      dropExpiredApiAccessPartitions: jest.fn().mockResolvedValue(0),
    };
    const service = new ApiAccessPartitionService(prisma as any);
    await service.ensureMonth(new Date('2026-09-15T00:00:00Z'));

    expect(prisma.ensureApiAccessPartitionMonth).toHaveBeenCalledWith(
      new Date('2026-09-01T00:00:00.000Z'),
    );
  });

  it('rejects dates that cannot produce a strictly allowlisted partition identifier', async () => {
    const prisma = { ensureApiAccessPartitionMonth: jest.fn() };
    const service = new ApiAccessPartitionService(prisma as any);
    await expect(service.ensureMonth(new Date('invalid'))).rejects.toThrow('分区月份无效');
    expect(prisma.ensureApiAccessPartitionMonth).not.toHaveBeenCalled();
  });
});
