import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';

const API_ACCESS_PARTITION = /^ApiAccessLog_[0-9]{4}_[0-9]{2}$/;

/**
 * Narrow cross-tenant database surface for the system-owned retention job.
 * It is never injected into HTTP controllers or tenant request services.
 */
@Injectable()
export class ObservabilityMaintenancePrismaService {
  constructor(private readonly prisma: PrismaService) {}

  get tenant() { return this.prisma.tenant; }
  get operationLog() { return this.prisma.operationLog; }
  get loginLog() { return this.prisma.loginLog; }
  get platformOperationLog() { return this.prisma.platformOperationLog; }
  get platformLoginLog() { return this.prisma.platformLoginLog; }
  get apiAccessLog() { return this.prisma.apiAccessLog; }
  get apiErrorLog() { return this.prisma.apiErrorLog; }
  get frontendErrorLog() { return this.prisma.frontendErrorLog; }
  get jobExecutionLog() { return this.prisma.jobExecutionLog; }
  get logRetentionRun() { return this.prisma.logRetentionRun; }
  get logArchiveManifest() { return this.prisma.logArchiveManifest; }

  async ensureApiAccessPartitionMonth(month: Date): Promise<void> {
    this.assertDate(month);
    const start = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1));
    const end = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1));
    const suffix = `${start.getUTCFullYear()}_${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
    const target = `ApiAccessLog_${suffix}`;
    const staging = `ApiAccessLog_default_stage_${suffix}`;
    this.assertGeneratedIdentifier(target, API_ACCESS_PARTITION, '分区标识无效');
    this.assertGeneratedIdentifier(
      staging,
      /^ApiAccessLog_default_stage_[0-9]{4}_[0-9]{2}$/,
      '分区 staging 标识无效',
    );
    const existing = await this.partitionNames();
    this.assertAttachedPartitionNames(existing);
    if (existing.some((row) => row.name === target)) return;
    const startDate = start.toISOString().slice(0, 10);
    const endDate = end.toISOString().slice(0, 10);
    const statements = [
      'LOCK TABLE "ApiAccessLog" IN ACCESS EXCLUSIVE MODE',
      'ALTER TABLE "ApiAccessLog" DETACH PARTITION "ApiAccessLog_default"',
      `ALTER TABLE "ApiAccessLog_default" RENAME TO "${staging}"`,
      'CREATE TABLE "ApiAccessLog_default" PARTITION OF "ApiAccessLog" DEFAULT',
      `CREATE TABLE "${target}" PARTITION OF "ApiAccessLog" FOR VALUES FROM ('${startDate}') TO ('${endDate}')`,
      `INSERT INTO "ApiAccessLog" SELECT * FROM "${staging}"`,
      `DROP TABLE "${staging}"`,
    ];
    await this.prisma.$transaction(async (transaction) => {
      for (const statement of statements) await transaction.$executeRawUnsafe(statement);
    }, { timeout: 60_000, maxWait: 10_000 });
  }

  async dropExpiredApiAccessPartitions(cutoff: Date): Promise<number> {
    this.assertDate(cutoff);
    const rows = await this.partitionNames();
    this.assertAttachedPartitionNames(rows);
    let dropped = 0;
    for (const row of rows) {
      if (row.name === 'ApiAccessLog_default') continue;
      const [, , year, month] = row.name.split('_');
      const partitionEnd = new Date(Date.UTC(Number(year), Number(month), 1));
      if (partitionEnd > cutoff) continue;
      await this.prisma.$executeRawUnsafe(`DROP TABLE "${row.name}"`);
      dropped += 1;
    }
    return dropped;
  }

  private partitionNames(): Promise<Array<{ name: string }>> {
    return this.prisma.$queryRawUnsafe(`
      SELECT child.relname AS name
      FROM pg_inherits
      JOIN pg_class parent ON pg_inherits.inhparent = parent.oid
      JOIN pg_class child ON pg_inherits.inhrelid = child.oid
      WHERE parent.relname = 'ApiAccessLog'
    `);
  }

  private assertAttachedPartitionNames(rows: Array<{ name: string }>): void {
    if (rows.some((row) => row.name !== 'ApiAccessLog_default' && !API_ACCESS_PARTITION.test(row.name))) {
      throw new BadRequestException('数据库包含非法 API 访问日志分区标识');
    }
  }

  private assertDate(value: Date): void {
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
      throw new BadRequestException('分区月份无效');
    }
  }

  private assertGeneratedIdentifier(value: string, pattern: RegExp, message: string): void {
    if (!pattern.test(value)) throw new BadRequestException(message);
  }
}
