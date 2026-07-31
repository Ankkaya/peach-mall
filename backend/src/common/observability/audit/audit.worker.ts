import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DeliveryStatus, PlatformOperationAction, Prisma } from '@prisma/client';
import { ConnectionOptions, Job, Worker as BullWorker } from 'bullmq';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { boundedJson } from '../bounded-json';
import { SensitiveDataSanitizer } from '../sensitive-data-sanitizer';
import { StructuredLoggerService } from '../structured-logger.service';
import { MetricsService } from '../metrics.service';
import {
  AUDIT_BULLMQ_CONNECTION,
  AUDIT_QUEUE_NAME,
  AUDIT_QUEUE_PREFIX,
  AUDIT_VALUE_MAX_BYTES,
  AuditEnvelope,
} from './audit.types';

@Injectable()
export class AuditWorker implements OnModuleInit, OnModuleDestroy {
  private worker?: BullWorker<AuditEnvelope>;
  private activeDeliveries = 0;
  private queueDrained = false;

  constructor(
    @Inject(AUDIT_BULLMQ_CONNECTION)
    private readonly connection: ConnectionOptions,
    private readonly tenantContext: TenantContextService,
    private readonly tenantPrisma: TenantPrismaService,
    private readonly platformPrisma: PlatformPrismaService,
    private readonly sanitizer: SensitiveDataSanitizer,
    private readonly metrics: MetricsService,
    private readonly logger: StructuredLoggerService,
  ) {}

  onModuleInit(): void {
    this.worker = new BullWorker<AuditEnvelope>(
      AUDIT_QUEUE_NAME,
      async (job) => {
        this.queueDrained = false;
        this.activeDeliveries += 1;
        this.safeQueueLag(job.data);
        try {
          await this.persist(job.data);
          this.safeDeliveryMetric('delivered');
        } finally {
          this.activeDeliveries = Math.max(0, this.activeDeliveries - 1);
          if (this.queueDrained && this.activeDeliveries === 0) this.safeSetQueueLag(0);
        }
      },
      { connection: this.connection, prefix: AUDIT_QUEUE_PREFIX, concurrency: 5 },
    );
    this.worker.on('failed', (job, error) => {
      if (!job) {
        return;
      }
      if (!this.isExhausted(job)) {
        this.safeDeliveryMetric('retry');
        return;
      }
      void this.recordDeadLetter(job.data, job.attemptsMade, error).catch((deadLetterError) => {
        this.safeLog('审计死信写入失败', deadLetterError, job.data.eventId);
      });
    });
    this.worker.on('drained', () => {
      // BullMQ may emit drained while concurrent jobs are still active. Keep
      // their observed age until all active deliveries finish.
      this.queueDrained = true;
      if (this.activeDeliveries === 0) this.safeSetQueueLag(0);
    });
    this.worker.on('error', (error) => this.safeLog('审计队列 worker 错误', error));
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }

  async persist(event: AuditEnvelope): Promise<void> {
    try {
      if (event.actorDomain === 'TENANT') {
        const tenantId = this.requireTenantId(event);
        await this.tenantContext.run({ tenantId }, async () => {
          await this.tenantPrisma.operationLog.create({
            data: this.tenantPrisma.withTenantData(this.tenantLogData(event)),
          });
        });
        return;
      }

      await this.platformPrisma.platformOperationLog.create({
        data: this.platformLogData(event),
      });
    } catch (error) {
      if (this.isUniqueConflict(error)) {
        return;
      }
      throw error;
    }
  }

  async recordDeadLetter(event: AuditEnvelope, attempts: number, error: unknown): Promise<void> {
    const summary = boundedJson(event, AUDIT_VALUE_MAX_BYTES).value || {
      eventId: event.eventId,
      truncated: true,
    };
    const data = {
      eventId: event.eventId,
      actorDomain: event.actorDomain,
      tenantId: event.tenantId,
      eventType: 'AUDIT',
      summary,
      status: DeliveryStatus.DEAD,
      attempts,
      lastError: this.errorText(error),
    };

    let created = false;
    try {
      if (event.actorDomain === 'TENANT') {
        const tenantId = this.requireTenantId(event);
        await this.tenantContext.run({ tenantId }, async () => {
          await this.tenantPrisma.logDeadLetter.create({
            data: this.tenantPrisma.withTenantData(data),
          });
        });
        created = true;
      } else {
        await this.platformPrisma.logDeadLetter.create({ data });
        created = true;
      }
    } catch (deadLetterError) {
      if (!this.isUniqueConflict(deadLetterError)) {
        throw deadLetterError;
      }
    }
    if (created) this.safeDeliveryMetric('dead_letter');
  }

  private tenantLogData(
    event: AuditEnvelope,
  ): Omit<Prisma.OperationLogUncheckedCreateInput, 'tenantId'> {
    return {
      eventId: event.eventId,
      userId: event.actorId,
      username: event.username,
      actorDomain: event.actorDomain,
      requestId: event.requestId,
      traceId: event.traceId,
      action: event.action,
      semanticAction: event.semanticAction,
      source: event.source,
      success: event.success,
      module: event.module,
      targetId: event.targetId,
      targetType: event.targetType,
      description: event.description,
      method: event.method,
      path: event.path,
      ip: event.ip,
      userAgent: event.userAgent,
      statusCode: event.statusCode,
      duration: event.duration,
      requestBody: event.requestBody,
      beforeValue: this.json(event.beforeValue),
      afterValue: this.json(event.afterValue),
      diff: this.json(event.diff),
      truncated: event.truncated || false,
      originalBytes: event.originalBytes,
      error: event.error,
      createdAt: new Date(event.occurredAt),
    };
  }

  private platformLogData(event: AuditEnvelope): Prisma.PlatformOperationLogUncheckedCreateInput {
    return {
      eventId: event.eventId,
      platformUserId: event.actorDomain === 'PLATFORM' ? event.actorId : undefined,
      username: event.username,
      actorDomain: event.actorDomain,
      requestId: event.requestId,
      traceId: event.traceId,
      action: this.platformAction(event.action),
      semanticAction: event.semanticAction,
      source: event.source,
      module: event.module,
      targetId: event.targetId,
      targetType: event.targetType,
      description: event.description,
      requestBody: event.requestBody,
      beforeValue: this.json(event.beforeValue),
      afterValue: this.json(event.afterValue),
      diff: this.json(event.diff),
      truncated: event.truncated || false,
      originalBytes: event.originalBytes,
      ip: event.ip,
      userAgent: event.userAgent,
      method: event.method,
      path: event.path,
      statusCode: event.statusCode,
      duration: event.duration,
      success: event.success,
      error: event.error,
      createdAt: new Date(event.occurredAt),
    };
  }

  private platformAction(action: string): PlatformOperationAction {
    return ['CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'LOGOUT'].includes(action)
      ? action as PlatformOperationAction
      : PlatformOperationAction.OTHER;
  }

  private json(value: unknown): Prisma.InputJsonValue | undefined {
    return value === undefined ? undefined : value as Prisma.InputJsonValue;
  }

  private requireTenantId(event: AuditEnvelope): number {
    if (!Number.isInteger(event.tenantId) || Number(event.tenantId) <= 0) {
      throw new Error('TENANT 审计事件缺少有效 tenantId');
    }
    return Number(event.tenantId);
  }

  private isExhausted(job: Job<AuditEnvelope>): boolean {
    return job.attemptsMade >= Number(job.opts.attempts || 1);
  }

  private isUniqueConflict(error: unknown): boolean {
    return typeof error === 'object' && error !== null
      && 'code' in error && (error as { code?: unknown }).code === 'P2002';
  }

  private errorText(error: unknown): string {
    const safe = this.sanitizer.sanitize(error instanceof Error ? error.message : error);
    return String(safe || 'UnknownError').slice(0, 4_000);
  }

  private safeLog(message: string, error: unknown, eventId?: string): void {
    try {
      this.logger.error({ message, error, eventId });
    } catch {
      // 可观测性失败不能导致 worker 崩溃。
    }
  }

  private safeQueueLag(event: AuditEnvelope): void {
    const occurredAt = Date.parse(event.occurredAt);
    this.safeSetQueueLag(Number.isFinite(occurredAt) ? (Date.now() - occurredAt) / 1_000 : 0);
  }

  private safeSetQueueLag(seconds: number): void {
    try {
      this.metrics.setAuditQueueLag(seconds);
    } catch (error) {
      this.safeLog('审计队列延迟指标记录失败', error);
    }
  }

  private safeDeliveryMetric(
    outcome: Parameters<MetricsService['recordAuditDelivery']>[0]['outcome'],
  ): void {
    try {
      this.metrics.recordAuditDelivery({ outcome });
    } catch (error) {
      this.safeLog('审计投递结果指标记录失败', error);
    }
  }
}
