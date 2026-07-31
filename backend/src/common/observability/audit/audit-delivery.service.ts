import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { boundedJson } from '../bounded-json';
import { MetricsService } from '../metrics.service';
import { SensitiveDataSanitizer } from '../sensitive-data-sanitizer';
import { StructuredLoggerService } from '../structured-logger.service';
import { AuditWorker } from './audit.worker';
import {
  AUDIT_ENVELOPE_MAX_BYTES,
  AUDIT_QUEUE,
  AUDIT_VALUE_MAX_BYTES,
  AuditDeliveryResult,
  AuditEnvelope,
  AuditQueueLike,
} from './audit.types';

const QUEUE_OPTIONS = {
  attempts: 8,
  backoff: { type: 'exponential', delay: 1_000 },
  removeOnComplete: { age: 24 * 60 * 60, count: 10_000 },
  removeOnFail: false,
} as const;

@Injectable()
export class AuditDeliveryService implements OnModuleDestroy {
  constructor(
    @Inject(AUDIT_QUEUE) private readonly queue: AuditQueueLike,
    private readonly worker: AuditWorker,
    private readonly sanitizer: SensitiveDataSanitizer,
    private readonly metrics: MetricsService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.queue.close?.();
  }

  async enqueue(event: AuditEnvelope): Promise<AuditDeliveryResult> {
    const payload = this.prepare(event);
    try {
      await this.queue.add('persist', payload, {
        ...QUEUE_OPTIONS,
        jobId: payload.eventId,
      });
      this.safeMetric(payload);
      this.safeDeliveryMetric('redis_accepted', payload.eventId);
      return { acceptedBy: 'redis' };
    } catch (redisError) {
      this.safeLog('审计 Redis 入队失败，尝试 PostgreSQL fallback', redisError, payload.eventId);
      try {
        await this.worker.persist(payload);
        this.safeMetric(payload);
        this.safeDeliveryMetric('postgres_fallback', payload.eventId);
        return { acceptedBy: 'postgresql' };
      } catch (postgresError) {
        this.safeLog('审计 Redis 与 PostgreSQL fallback 均失败', postgresError, payload.eventId);
        throw new Error('审计事件无法被可靠接收', { cause: postgresError });
      }
    }
  }

  prepare(event: AuditEnvelope): AuditEnvelope {
    const safe = this.sanitizer.sanitize(event) as AuditEnvelope;
    const payload: AuditEnvelope = {
      eventId: this.boundString(safe.eventId, 200) || '',
      actorDomain: safe.actorDomain,
      tenantId: safe.tenantId,
      actorId: safe.actorId,
      username: this.boundString(safe.username, 500),
      requestId: this.boundString(safe.requestId, 200) || '',
      traceId: this.boundString(safe.traceId, 200),
      module: this.boundString(safe.module, 160) || 'unknown',
      action: safe.action,
      semanticAction: this.boundString(safe.semanticAction, 160) || 'UNKNOWN',
      targetType: this.boundString(safe.targetType, 160) || 'unknown',
      targetId: this.boundString(safe.targetId, 500),
      success: Boolean(safe.success),
      beforeValue: this.boundValue(safe.beforeValue),
      afterValue: this.boundValue(safe.afterValue),
      diff: this.boundValue(safe.diff) as AuditEnvelope['diff'],
      source: this.boundString(safe.source, 80),
      description: this.boundString(safe.description, 2_000),
      method: this.boundString(safe.method, 16),
      path: this.boundString(safe.path, 2_000),
      ip: this.boundString(safe.ip, 128),
      userAgent: this.boundString(safe.userAgent, 2_000),
      statusCode: safe.statusCode,
      duration: safe.duration,
      requestBody: this.boundSerializedValue(safe.requestBody),
      error: this.boundSerializedValue(safe.error),
      truncated: safe.truncated,
      originalBytes: safe.originalBytes,
      occurredAt: this.boundString(safe.occurredAt, 64) || new Date().toISOString(),
    };
    this.validate(payload);

    const whole = boundedJson(payload, AUDIT_ENVELOPE_MAX_BYTES);
    if (!whole.truncated) {
      return whole.value as AuditEnvelope;
    }

    const marker = `[TRUNCATED ENVELOPE ${whole.originalBytes} BYTES]`;
    return {
      ...payload,
      beforeValue: undefined,
      afterValue: undefined,
      diff: undefined,
      requestBody: payload.requestBody ? marker : undefined,
      error: payload.error ? marker : undefined,
      truncated: true,
      originalBytes: Math.max(payload.originalBytes || 0, whole.originalBytes),
    };
  }

  private validate(event: AuditEnvelope): void {
    if (!/^[A-Za-z0-9_.-]{1,200}$/.test(event.eventId)) {
      throw new Error('审计 eventId 格式无效');
    }
    if (!event.requestId || !event.module || !event.semanticAction || !event.targetType) {
      throw new Error('审计事件缺少必填语义字段');
    }
    if (!['TENANT', 'PLATFORM', 'SYSTEM', 'ANONYMOUS'].includes(event.actorDomain)) {
      throw new Error('审计 actorDomain 无效');
    }
    if (event.actorDomain === 'TENANT'
      && (!Number.isInteger(event.tenantId) || Number(event.tenantId) <= 0)) {
      throw new Error('TENANT 审计事件缺少有效 tenantId');
    }
  }

  private boundSerializedValue(value: unknown): string | undefined {
    if (value === undefined || value === null) {
      return undefined;
    }
    if (typeof value !== 'string') {
      return boundedJson(value, AUDIT_VALUE_MAX_BYTES).text;
    }
    try {
      return boundedJson(JSON.parse(value), AUDIT_VALUE_MAX_BYTES).text;
    } catch {
      return this.boundString(value, AUDIT_VALUE_MAX_BYTES);
    }
  }

  private boundValue(value: unknown): unknown {
    if (value === undefined) {
      return undefined;
    }
    return boundedJson(value, AUDIT_VALUE_MAX_BYTES).value;
  }

  private boundString(value: unknown, maxBytes: number): string | undefined {
    if (value === undefined || value === null) {
      return undefined;
    }
    const text = String(value);
    if (Buffer.byteLength(text, 'utf8') <= maxBytes) {
      return text;
    }
    let bytes = 0;
    let output = '';
    for (const character of text) {
      const characterBytes = Buffer.byteLength(character, 'utf8');
      if (bytes + characterBytes > maxBytes) {
        break;
      }
      output += character;
      bytes += characterBytes;
    }
    return output;
  }

  private safeMetric(event: AuditEnvelope): void {
    try {
      this.metrics.recordAudit({
        module: event.module,
        action: event.semanticAction,
        success: event.success,
      });
    } catch (error) {
      this.safeLog('审计指标记录失败', error, event.eventId);
    }
  }

  private safeDeliveryMetric(
    outcome: Parameters<MetricsService['recordAuditDelivery']>[0]['outcome'],
    eventId: string,
  ): void {
    try {
      this.metrics.recordAuditDelivery({ outcome });
    } catch (error) {
      this.safeLog('审计投递指标记录失败', error, eventId);
    }
  }

  private safeLog(message: string, error: unknown, eventId: string): void {
    try {
      this.logger.error({ message, error, eventId });
    } catch {
      // 日志失败不能改变审计持久化或业务结果。
    }
  }
}
