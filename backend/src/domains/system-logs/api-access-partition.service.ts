import { BadRequestException, Injectable } from '@nestjs/common';
import { ObservabilityMaintenancePrismaService } from '@/infrastructure/prisma/observability-maintenance-prisma.service';

@Injectable()
export class ApiAccessPartitionService {
  constructor(private readonly prisma: ObservabilityMaintenancePrismaService) {}

  async maintain(now = new Date()): Promise<void> {
    this.assertDate(now);
    const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    await this.ensureMonth(nextMonth);
    await this.dropPartitionsBefore(new Date(now.getTime() - 30 * 24 * 60 * 60 * 1_000));
  }

  async ensureMonth(month: Date): Promise<void> {
    this.assertDate(month);
    const start = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1));
    await this.prisma.ensureApiAccessPartitionMonth(start);
  }

  async dropPartitionsBefore(cutoff: Date): Promise<number> {
    this.assertDate(cutoff);
    return this.prisma.dropExpiredApiAccessPartitions(cutoff);
  }

  private assertDate(value: Date): void {
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
      throw new BadRequestException('分区月份无效');
    }
  }
}
