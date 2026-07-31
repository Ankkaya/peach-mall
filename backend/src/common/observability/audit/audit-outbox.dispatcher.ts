import { Injectable } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DeliveryStatus } from '@prisma/client';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';
import { SensitiveDataSanitizer } from '../sensitive-data-sanitizer';
import { StructuredLoggerService } from '../structured-logger.service';
import { MetricsService } from '../metrics.service';
import { AuditDeliveryService } from './audit-delivery.service';
import { AuditWorker } from './audit.worker';
import { AuditEnvelope } from './audit.types';

const MAX_ATTEMPTS = 8;
const CLAIM_TIMEOUT_MS = 5 * 60 * 1_000;

@Injectable()
export class AuditOutboxDispatcher {
  private dispatching = false;

  constructor(
    private readonly platformPrisma: PlatformPrismaService,
    private readonly delivery: AuditDeliveryService,
    private readonly worker: AuditWorker,
    private readonly sanitizer: SensitiveDataSanitizer,
    private readonly metrics: MetricsService,
    private readonly logger: StructuredLoggerService,
  ) {}

  @Interval(5_000)
  async scheduledDispatch(): Promise<void> {
    if (this.dispatching) {
      return;
    }
    this.dispatching = true;
    try {
      await this.dispatchBatch();
    } catch (error) {
      this.safeLog('审计 outbox 调度失败', error);
    } finally {
      this.dispatching = false;
    }
  }

  async dispatchBatch(limit = 50): Promise<number> {
    const now = new Date();
    const staleClaim = new Date(now.getTime() - CLAIM_TIMEOUT_MS);
    const rows = await this.platformPrisma.auditOutbox.findMany({
      where: {
        OR: [
          {
            status: DeliveryStatus.PENDING,
            OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
          },
          {
            status: DeliveryStatus.PROCESSING,
            claimedAt: { lte: staleClaim },
          },
        ],
      },
      orderBy: { createdAt: 'asc' },
      take: Math.min(Math.max(limit, 1), 200),
    });
    let delivered = 0;

    for (const row of rows) {
      const claim = await this.platformPrisma.auditOutbox.updateMany({
        where: {
          id: row.id,
          OR: [
            { status: DeliveryStatus.PENDING },
            {
              status: DeliveryStatus.PROCESSING,
              claimedAt: { lte: staleClaim },
            },
          ],
        },
        data: {
          status: DeliveryStatus.PROCESSING,
          claimedAt: now,
          attempts: { increment: 1 },
        },
      });
      if (claim.count !== 1) {
        continue;
      }

      const event = row.payload as unknown as AuditEnvelope;
      try {
        await this.delivery.enqueue(event);
        await this.platformPrisma.auditOutbox.update({
          where: { id: row.id },
          data: {
            status: DeliveryStatus.DELIVERED,
            deliveredAt: new Date(),
            lastError: null,
          },
        });
        delivered += 1;
      } catch (error) {
        await this.handleFailure(row.id, event, row.attempts + 1, error);
      }
    }

    return delivered;
  }

  private async handleFailure(
    rowId: number,
    event: AuditEnvelope,
    attempts: number,
    error: unknown,
  ): Promise<void> {
    const exhausted = attempts >= MAX_ATTEMPTS;
    if (exhausted) {
      // 先持久化死信再结束 outbox；若死信库暂时不可用，PROCESSING 行会被
      // stale-claim 机制重新拾取，避免出现 DEAD 但无死信详情的永久丢失。
      await this.worker.recordDeadLetter(event, attempts, error);
    }
    await this.platformPrisma.auditOutbox.update({
      where: { id: rowId },
      data: exhausted
        ? {
            status: DeliveryStatus.DEAD,
            lastError: this.errorText(error),
          }
        : {
            status: DeliveryStatus.PENDING,
            nextRetryAt: new Date(Date.now() + this.retryDelay(attempts)),
            claimedAt: null,
            lastError: this.errorText(error),
        },
    });
    if (!exhausted) this.safeRetryMetric();
  }

  private retryDelay(attempts: number): number {
    return Math.min(60 * 60 * 1_000, 1_000 * 2 ** Math.max(0, attempts - 1));
  }

  private errorText(error: unknown): string {
    const safe = this.sanitizer.sanitize(error instanceof Error ? error.message : error);
    return String(safe || 'UnknownError').slice(0, 4_000);
  }

  private safeLog(message: string, error: unknown): void {
    try {
      this.logger.error({ message, error });
    } catch {
      // 调度错误日志失败不能打断下一轮调度。
    }
  }

  private safeRetryMetric(): void {
    try {
      this.metrics.recordAuditDelivery({ outcome: 'retry' });
    } catch (error) {
      this.safeLog('审计 outbox 重试指标记录失败', error);
    }
  }
}
