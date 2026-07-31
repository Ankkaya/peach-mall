import { BadRequestException, Injectable } from '@nestjs/common';
import type { ActorDomain, AlertLifecycle } from '@prisma/client';
import { createHash } from 'node:crypto';
import { boundedJson } from '@/common/observability/bounded-json';
import { MetricsService } from '@/common/observability/metrics.service';
import { SensitiveDataSanitizer } from '@/common/observability/sensitive-data-sanitizer';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';

export interface AlertEventInput {
  actorDomain: ActorDomain;
  tenantId?: number;
  fingerprint: string;
  ruleName: string;
  severity?: string;
  labels?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  lifecycle: Extract<AlertLifecycle, 'FIRING' | 'RESOLVED'>;
  startsAt: string;
  resolvedAt?: string;
  notificationStatus?: string;
  notificationError?: string;
}

@Injectable()
export class AlertEventService {
  constructor(
    private readonly tenantPrisma: TenantPrismaService,
    private readonly platformPrisma: PlatformPrismaService,
    private readonly tenantContext: TenantContextService,
    private readonly sanitizer: SensitiveDataSanitizer,
    private readonly metrics: MetricsService,
  ) {}

  async ingest(input: AlertEventInput): Promise<unknown> {
    this.validate(input);
    const tenantId = input.actorDomain === 'TENANT' ? requireTenantId(input.tenantId) : undefined;
    const startsAt = new Date(input.startsAt);
    const resolvedAt = input.lifecycle === 'RESOLVED'
      ? new Date(input.resolvedAt || Date.now())
      : null;
    const eventId = this.eventId(input.actorDomain, tenantId, input.fingerprint, input.startsAt);
    const labels = boundedJson(this.sanitizer.sanitize(input.labels || {}), 8 * 1024).value || {};
    const annotations = boundedJson(this.sanitizer.sanitize(input.annotations || {}), 8 * 1024).value || {};
    const common = {
      eventId,
      actorDomain: input.actorDomain,
      fingerprint: bound(String(this.sanitizer.sanitize(input.fingerprint)), 256),
      ruleName: bound(String(this.sanitizer.sanitize(input.ruleName)), 256),
      severity: input.severity
        ? bound(String(this.sanitizer.sanitize(input.severity)), 64)
        : undefined,
      labels,
      annotations,
      lifecycle: input.lifecycle,
      startsAt,
      resolvedAt,
      notificationStatus: input.notificationStatus
        ? bound(String(this.sanitizer.sanitize(input.notificationStatus)), 64)
        : undefined,
      notificationError: input.notificationError
        ? bound(String(this.sanitizer.sanitize(input.notificationError)), 2_000)
        : undefined,
    };
    const update = input.lifecycle === 'FIRING'
      ? {
          lifecycle: input.lifecycle,
          labels,
          annotations,
          severity: common.severity,
          resolvedAt: null,
          repeatCount: { increment: 1 },
          notificationStatus: common.notificationStatus,
          notificationError: common.notificationError,
        }
      : {
          lifecycle: input.lifecycle,
          labels,
          annotations,
          severity: common.severity,
          resolvedAt,
          notificationStatus: common.notificationStatus,
          notificationError: common.notificationError,
        };
    const operation = input.actorDomain === 'TENANT'
      ? this.tenantContext.run({ tenantId: tenantId! }, () =>
          this.tenantPrisma.alertEvent.upsert({
            where: { eventId },
            update,
            create: { ...common, tenantId: tenantId! },
          }))
      : this.platformPrisma.alertEvent.upsert({
          where: { eventId },
          update,
          create: { ...common, tenantId: null },
        });
    const result = await operation;
    try {
      this.metrics.recordAlert({ action: input.lifecycle });
    } catch {
      // 指标失败不影响 Grafana webhook 的幂等写入结果。
    }
    return result;
  }

  eventId(
    actorDomain: ActorDomain,
    tenantId: number | undefined,
    fingerprint: string,
    startsAt: string,
  ): string {
    const scope = actorDomain === 'TENANT' ? `tenant:${requireTenantId(tenantId)}` : actorDomain.toLowerCase();
    return createHash('sha256')
      .update(`${actorDomain}\n${scope}\n${fingerprint}\n${new Date(startsAt).toISOString()}`, 'utf8')
      .digest('hex');
  }

  private validate(input: AlertEventInput): void {
    if (!['TENANT', 'PLATFORM', 'SYSTEM', 'ANONYMOUS'].includes(input.actorDomain)) {
      throw new BadRequestException('告警 actorDomain 无效');
    }
    if (!['FIRING', 'RESOLVED'].includes(input.lifecycle)) {
      throw new BadRequestException('告警生命周期无效');
    }
    if (!input.fingerprint || !input.ruleName || Number.isNaN(Date.parse(input.startsAt))) {
      throw new BadRequestException('告警事件字段无效');
    }
    if (input.lifecycle === 'RESOLVED'
      && input.resolvedAt
      && Number.isNaN(Date.parse(input.resolvedAt))) {
      throw new BadRequestException('告警恢复时间无效');
    }
    if (input.actorDomain === 'TENANT') requireTenantId(input.tenantId);
  }
}

function requireTenantId(value: number | undefined): number {
  if (!Number.isInteger(value) || Number(value) <= 0) throw new BadRequestException('租户告警缺少有效 tenantId');
  return Number(value);
}

function bound(value: string, maxBytes: number): string {
  const sanitized = String(value);
  if (Buffer.byteLength(sanitized, 'utf8') <= maxBytes) return sanitized;
  return Buffer.from(sanitized, 'utf8').subarray(0, maxBytes).toString('utf8').replace(/\uFFFD$/u, '');
}
