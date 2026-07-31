import { Injectable } from '@nestjs/common';
import { ActorDomain, LogAction, LoginLogType } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditDeliveryService } from '@/common/observability/audit/audit-delivery.service';
import { AuditEnvelope } from '@/common/observability/audit/audit.types';
import { RequestContextService } from '@/common/observability/request-context.service';
import { SensitiveDataSanitizer } from '@/common/observability/sensitive-data-sanitizer';
import { StructuredLoggerService } from '@/common/observability/structured-logger.service';
import { MetricsService } from '@/common/observability/metrics.service';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';

export interface PlatformLoginSecurityEventInput {
  type: LoginLogType;
  platformUserId?: number;
  username?: string;
  success: boolean;
  reasonCode?: string;
  message?: string;
  ip?: string;
  userAgent?: string;
}

type SafePlatformLoginEvent = PlatformLoginSecurityEventInput & {
  eventId: string;
  actorDomain: ActorDomain;
  requestId: string;
  traceId?: string;
};

@Injectable()
export class PlatformLoginLogService {
  constructor(
    private readonly prisma: PlatformPrismaService,
    private readonly requestContext: RequestContextService,
    private readonly delivery: AuditDeliveryService,
    private readonly sanitizer: SensitiveDataSanitizer,
    private readonly metrics: MetricsService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async record(input: PlatformLoginSecurityEventInput): Promise<void> {
    const event = this.prepare(input);
    try {
      await this.prisma.platformLoginLog.create({
        data: {
          eventId: event.eventId,
          platformUserId: event.success ? event.platformUserId : undefined,
          username: event.username,
          actorDomain: event.actorDomain,
          requestId: event.requestId,
          traceId: event.traceId,
          type: event.type,
          ip: event.ip,
          userAgent: event.userAgent,
          success: event.success,
          reasonCode: event.reasonCode,
          message: event.message,
        },
      });
      this.metricSafely(event);
      return;
    } catch (error) {
      this.safeLog('平台登录安全日志直写失败，转入 durable fallback', error, event.eventId);
    }

    await this.fallback(event);
  }

  private prepare(input: PlatformLoginSecurityEventInput): SafePlatformLoginEvent {
    const context = this.requestContext.get();
    const safe = this.sanitizer.sanitize({
      type: input.type,
      platformUserId: input.platformUserId,
      username: input.username,
      success: input.success,
      reasonCode: input.reasonCode,
      message: input.message,
      ip: input.ip,
      userAgent: input.userAgent,
    }) as PlatformLoginSecurityEventInput;
    const success = Boolean(safe.success);
    const platformUserId = success && this.positiveInteger(safe.platformUserId)
      ? Number(safe.platformUserId)
      : undefined;
    return {
      eventId: randomUUID(),
      actorDomain: success && platformUserId ? ActorDomain.PLATFORM : ActorDomain.ANONYMOUS,
      requestId: this.bound(context?.requestId, 200) || randomUUID(),
      traceId: this.bound(context?.traceId, 200),
      type: safe.type,
      platformUserId,
      username: this.bound(safe.username, 500),
      success,
      reasonCode: this.bound(safe.reasonCode, 160),
      message: this.bound(safe.message, 2_000),
      ip: this.bound(safe.ip, 128),
      userAgent: this.bound(safe.userAgent, 2_000),
    };
  }

  private async fallback(event: SafePlatformLoginEvent): Promise<void> {
    const envelope: AuditEnvelope = {
      eventId: event.eventId,
      actorDomain: event.actorDomain,
      actorId: event.success ? event.platformUserId : undefined,
      username: event.username,
      requestId: event.requestId,
      traceId: event.traceId,
      module: 'platform-login-security',
      action: event.type === LoginLogType.LOGIN
        ? LogAction.LOGIN
        : event.type === LoginLogType.LOGOUT ? LogAction.LOGOUT : LogAction.OTHER,
      semanticAction: 'LOGIN_SECURITY_FALLBACK',
      targetType: 'PlatformLoginLog',
      targetId: event.success && event.platformUserId
        ? `platform-user-${event.platformUserId}`
        : undefined,
      success: event.success,
      source: 'login-security-fallback',
      description: this.bound(
        `${event.type}:${event.reasonCode || 'UNSPECIFIED'}${event.message ? `:${event.message}` : ''}`,
        2_000,
      ),
      ip: event.ip,
      userAgent: event.userAgent,
      occurredAt: new Date().toISOString(),
    };
    try {
      await this.delivery.enqueue(envelope);
      this.metricSafely(event);
    } catch (error) {
      this.safeLog('平台登录安全日志 durable fallback 失败（认证结果保持不变）', error, event.eventId);
    }
  }

  private positiveInteger(value: unknown): boolean {
    return Number.isInteger(value) && Number(value) > 0;
  }

  private bound(value: unknown, maxBytes: number): string | undefined {
    if (value === undefined || value === null) return undefined;
    const text = this.redactHeaderSecrets(String(value));
    if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text;
    let output = '';
    let bytes = 0;
    for (const character of text) {
      const size = Buffer.byteLength(character, 'utf8');
      if (bytes + size > maxBytes) break;
      output += character;
      bytes += size;
    }
    return output;
  }

  private redactHeaderSecrets(value: string): string {
    return value
      .replace(/\b(authorization|cookie|set-cookie)\s*[:=]\s*[^\r\n]*/gi, '$1: [REDACTED]')
      .replace(/\b(access[_-]?token|refresh[_-]?token|password|jwt)\s*=\s*[^;\s,]+/gi, '$1=[REDACTED]');
  }

  private safeLog(message: string, error: unknown, eventId: string): void {
    try {
      this.logger.error({ message, error, eventId });
    } catch {
      // Logging failures must never alter authentication results.
    }
  }

  private metricSafely(event: SafePlatformLoginEvent): void {
    try {
      this.metrics.recordLoginSecurity({
        type: event.type,
        success: event.success,
        reasonCode: event.reasonCode,
      });
    } catch (error) {
      this.safeLog('平台登录安全指标记录失败', error, event.eventId);
    }
  }
}
