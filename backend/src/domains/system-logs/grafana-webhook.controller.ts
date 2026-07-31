import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Headers,
  Post,
  SetMetadata,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { ActorDomain } from '@prisma/client';
import { EXCLUDE_ACCESS_LOG_KEY, EXCLUDE_AUDIT_LOG_KEY } from '@/common/observability/metrics.controller';
import { AlertEventService } from './alert-event.service';

interface GrafanaAlert {
  status?: string;
  fingerprint?: string;
  labels?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  startsAt?: string;
  endsAt?: string;
}

interface GrafanaWebhookPayload {
  status?: string;
  alerts?: GrafanaAlert[];
  commonLabels?: Record<string, unknown>;
}

@SetMetadata(EXCLUDE_ACCESS_LOG_KEY, true)
@SetMetadata(EXCLUDE_AUDIT_LOG_KEY, true)
@Controller('internal/observability')
export class GrafanaWebhookController {
  constructor(private readonly alerts: AlertEventService) {}

  @Post('grafana-alerts')
  async receive(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() payload: GrafanaWebhookPayload,
  ): Promise<{ accepted: number }> {
    this.authorize(firstHeader(headers['x-observability-webhook-token']) || '');
    if (!Array.isArray(payload?.alerts) || payload.alerts.length < 1 || payload.alerts.length > 100) {
      throw new BadRequestException('Grafana 告警事件数量无效');
    }
    let accepted = 0;
    for (const alert of payload.alerts) {
      const lifecycle = normalizeLifecycle(alert.status || payload.status);
      const labels = isRecord(alert.labels) ? alert.labels : {};
      const annotations = isRecord(alert.annotations) ? alert.annotations : {};
      const startsAt = requiredDate(alert.startsAt, 'Grafana 告警开始时间无效');
      const actorDomain = normalizeActorDomain(labels.actor_domain);
      const tenantId = actorDomain === 'TENANT' ? positiveTenantId(labels.tenant_id) : undefined;
      const ruleName = stringValue(labels.alertname)
        || stringValue(payload.commonLabels?.alertname)
        || 'UnnamedAlert';
      const fingerprint = stringValue(alert.fingerprint)
        || createHash('sha256').update(`${ruleName}\n${JSON.stringify(labels)}`, 'utf8').digest('hex');
      const resolvedAt = lifecycle === 'RESOLVED'
        ? optionalResolvedDate(alert.endsAt)
        : undefined;
      await this.alerts.ingest({
        actorDomain,
        tenantId,
        fingerprint,
        ruleName,
        severity: stringValue(labels.severity),
        labels,
        annotations,
        lifecycle,
        startsAt,
        resolvedAt,
        notificationStatus: 'RECEIVED',
      });
      accepted += 1;
    }
    return { accepted };
  }

  private authorize(supplied: string): void {
    const configured = process.env.GRAFANA_WEBHOOK_TOKEN || '';
    if (configured.length < 32 || !constantTimeWebhookTokenEquals(configured, supplied)) {
      throw new ForbiddenException('Grafana Webhook 未授权');
    }
  }
}

export function constantTimeWebhookTokenEquals(expected: string, supplied: string): boolean {
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  const suppliedDigest = createHash('sha256').update(supplied, 'utf8').digest();
  return timingSafeEqual(expectedDigest, suppliedDigest);
}

function normalizeLifecycle(value: unknown): 'FIRING' | 'RESOLVED' {
  const normalized = String(value || '').toUpperCase();
  if (normalized !== 'FIRING' && normalized !== 'RESOLVED') {
    throw new BadRequestException('Grafana 告警状态无效');
  }
  return normalized;
}

function normalizeActorDomain(value: unknown): ActorDomain {
  const normalized = String(value || 'SYSTEM').toUpperCase();
  if (!['TENANT', 'PLATFORM', 'SYSTEM', 'ANONYMOUS'].includes(normalized)) {
    throw new BadRequestException('Grafana 告警 actorDomain 无效');
  }
  return normalized as ActorDomain;
}

function positiveTenantId(value: unknown): number {
  const tenantId = Number(value);
  if (!Number.isInteger(tenantId) || tenantId <= 0) {
    throw new BadRequestException('Grafana 租户告警缺少有效 tenant_id');
  }
  return tenantId;
}

function requiredDate(value: unknown, message: string): string {
  const date = String(value || '');
  if (!date || Number.isNaN(Date.parse(date))) throw new BadRequestException(message);
  return new Date(date).toISOString();
}

function optionalResolvedDate(value: unknown): string {
  const parsed = Date.parse(String(value || ''));
  if (!Number.isFinite(parsed) || new Date(parsed).getUTCFullYear() <= 1) return new Date().toISOString();
  return new Date(parsed).toISOString();
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
