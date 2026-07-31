import { BadRequestException, Injectable } from '@nestjs/common';
import { ObservabilityMaintenancePrismaService } from '@/infrastructure/prisma/observability-maintenance-prisma.service';

const PARTITION_IDENTIFIER = /^ApiAccessLog_[0-9]{4}_[0-9]{2}$/;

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
    const end = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1));
    const suffix = `${start.getUTCFullYear()}_${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
    const target = `ApiAccessLog_${suffix}`;
    const staging = `ApiAccessLog_default_stage_${suffix}`;
    this.assertIdentifier(target);
    if (!/^ApiAccessLog_default_stage_[0-9]{4}_[0-9]{2}$/.test(staging)) {
      throw new BadRequestException('分区 staging 标识无效');
    }
    const startDate = start.toISOString().slice(0, 10);
    const endDate = end.toISOString().slice(0, 10);
    if (typeof (this.prisma as any).queryPartitionNames === 'function') {
      const existing = await this.prisma.queryPartitionNames();
      if (existing.some((row) => row.name === target)) return;
    }
    // The parent lock closes the routing gap while the DEFAULT partition is
    // detached. Renaming it to a fixed allowlisted staging name lets all rows
    // be routed through the new month partition or the replacement DEFAULT.
    const statements = [
      'LOCK TABLE "ApiAccessLog" IN ACCESS EXCLUSIVE MODE',
      'ALTER TABLE "ApiAccessLog" DETACH PARTITION "ApiAccessLog_default"',
      `ALTER TABLE "ApiAccessLog_default" RENAME TO "${staging}"`,
      'CREATE TABLE "ApiAccessLog_default" PARTITION OF "ApiAccessLog" DEFAULT',
      `CREATE TABLE "${target}" PARTITION OF "ApiAccessLog" FOR VALUES FROM ('${startDate}') TO ('${endDate}')`,
      `INSERT INTO "ApiAccessLog" SELECT * FROM "${staging}"`,
      `DROP TABLE "${staging}"`,
    ];
    if (typeof (this.prisma as any).executePartitionTransaction === 'function') {
      await this.prisma.executePartitionTransaction(statements);
    } else {
      for (const statement of statements) await (this.prisma as any).$executeRawUnsafe(statement);
    }
  }

  async dropPartitionsBefore(cutoff: Date): Promise<number> {
    this.assertDate(cutoff);
    const query = (this.prisma as any).queryPartitionNames;
    const unsafeQuery = (this.prisma as any).$queryRawUnsafe;
    if (typeof query !== 'function' && typeof unsafeQuery !== 'function') return 0;
    const rows = typeof query === 'function'
      ? await query.call(this.prisma)
      : await unsafeQuery.call(this.prisma, `SELECT child.relname AS name FROM pg_inherits JOIN pg_class parent ON pg_inherits.inhparent = parent.oid JOIN pg_class child ON pg_inherits.inhrelid = child.oid WHERE parent.relname = 'ApiAccessLog'`) as Array<{ name: string }>;
    let dropped = 0;
    for (const row of rows) {
      if (!PARTITION_IDENTIFIER.test(row.name)) continue;
      const [, , year, month] = row.name.split('_');
      const partitionEnd = new Date(Date.UTC(Number(year), Number(month), 1));
      if (partitionEnd > cutoff) continue;
      this.assertIdentifier(row.name);
      if (typeof (this.prisma as any).executeRaw === 'function') {
        await this.prisma.executeRaw(`DROP TABLE "${row.name}"`);
      } else {
        await (this.prisma as any).$executeRawUnsafe(`DROP TABLE "${row.name}"`);
      }
      dropped += 1;
    }
    return dropped;
  }

  private assertDate(value: Date): void {
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
      throw new BadRequestException('分区月份无效');
    }
  }

  private assertIdentifier(value: string): void {
    if (!PARTITION_IDENTIFIER.test(value)) throw new BadRequestException('分区标识无效');
  }
}
