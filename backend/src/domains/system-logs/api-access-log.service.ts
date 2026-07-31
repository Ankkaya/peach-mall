import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { ActorDomain } from '@prisma/client';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { StructuredLoggerService } from '@/common/observability/structured-logger.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';

const DEFAULT_BATCH_SIZE = 100;
const DEFAULT_FLUSH_INTERVAL_MS = 1_000;
const DEFAULT_MAX_PENDING = 5_000;

export interface ApiAccessRecord {
  actorDomain: ActorDomain;
  tenantId?: number;
  userId?: number;
  username?: string;
  requestId: string;
  traceId?: string;
  route: string;
  method: string;
  statusCode: number;
  duration: number;
  ip?: string;
  userAgent?: string;
  startedAt: Date;
  endedAt: Date;
  slow: boolean;
}

@Injectable()
export class ApiAccessLogService implements OnModuleDestroy {
  private readonly pending: ApiAccessRecord[] = [];
  private readonly batchSize = positiveInteger(process.env.ACCESS_LOG_BATCH_SIZE, DEFAULT_BATCH_SIZE);
  private readonly flushIntervalMs = positiveInteger(
    process.env.ACCESS_LOG_FLUSH_INTERVAL_MS,
    DEFAULT_FLUSH_INTERVAL_MS,
  );
  private readonly maxPending = positiveInteger(
    process.env.ACCESS_LOG_MAX_PENDING,
    DEFAULT_MAX_PENDING,
  );
  private timer?: NodeJS.Timeout;
  private activeFlush?: Promise<void>;

  constructor(
    private readonly tenantPrisma: TenantPrismaService,
    private readonly platformPrisma: PlatformPrismaService,
    private readonly tenantContext: TenantContextService,
    private readonly logger: StructuredLoggerService,
  ) {}

  enqueue(record: ApiAccessRecord): void {
    try {
      if (this.pending.length >= this.maxPending) {
        this.safeLog('warn', '访问日志缓冲区已满，丢弃记录', {
          errorClass: 'ACCESS_LOG_BUFFER_FULL',
        });
        return;
      }
      this.pending.push(record);
      if (this.pending.length >= this.batchSize) {
        void this.flush();
      } else {
        this.scheduleFlush();
      }
    } catch (error) {
      this.safeLog('error', '访问日志入队失败', { error });
    }
  }

  flush(): Promise<void> {
    if (this.activeFlush) return this.activeFlush;
    this.clearTimer();
    const batch = this.pending.splice(0, this.batchSize);
    if (batch.length === 0) return Promise.resolve();

    this.activeFlush = this.persist(batch)
      .catch((error) => {
        this.safeLog('error', '访问日志批量持久化失败', {
          error,
          recordCount: batch.length,
        });
      })
      .finally(() => {
        this.activeFlush = undefined;
        if (this.pending.length > 0) {
          if (this.pending.length >= this.batchSize) void this.flush();
          else this.scheduleFlush();
        }
      });
    return this.activeFlush;
  }

  async onModuleDestroy(): Promise<void> {
    this.clearTimer();
    while (this.activeFlush || this.pending.length > 0) {
      if (this.activeFlush) await this.activeFlush;
      else await this.flush();
      this.clearTimer();
    }
  }

  private async persist(batch: ApiAccessRecord[]): Promise<void> {
    const tenantGroups = new Map<number, ApiAccessRecord[]>();
    const shared: ApiAccessRecord[] = [];

    for (const record of batch) {
      if (record.actorDomain === 'TENANT') {
        if (!Number.isInteger(record.tenantId) || Number(record.tenantId) <= 0) {
          this.safeLog('error', '租户访问日志缺少有效 tenantId', {
            requestId: record.requestId,
          });
          continue;
        }
        const tenantId = Number(record.tenantId);
        const group = tenantGroups.get(tenantId) || [];
        group.push(record);
        tenantGroups.set(tenantId, group);
      } else {
        shared.push({ ...record, tenantId: undefined });
      }
    }

    await Promise.all([
      ...Array.from(tenantGroups, ([tenantId, records]) =>
        this.tenantContext.run({ tenantId }, () =>
          this.tenantPrisma.apiAccessLog.createMany({ data: records }),
        )),
      ...(shared.length > 0
        ? [this.platformPrisma.apiAccessLog.createMany({ data: shared })]
        : []),
    ]);
  }

  private scheduleFlush(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, this.flushIntervalMs);
    this.timer.unref?.();
  }

  private clearTimer(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private safeLog(level: 'warn' | 'error', message: string, data: unknown): void {
    try {
      this.logger[level](message, data);
    } catch {
      // 可观测性故障不得改变业务请求。
    }
  }
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
