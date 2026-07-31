import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { ActorDomain } from '@prisma/client';
import { createHash } from 'node:crypto';
import { RequestContextService } from '@/common/observability/request-context.service';
import { SensitiveDataSanitizer } from '@/common/observability/sensitive-data-sanitizer';
import { MetricsService } from '@/common/observability/metrics.service';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';
import { FrontendErrorEventDto } from './dto/frontend-error-event.dto';

const MAX_BODY_BYTES = 32 * 1024;
const ALLOWED_EVENT_KEYS = new Set([
  'fingerprint',
  'message',
  'stack',
  'route',
  'buildVersion',
  'browser',
  'requestId',
  'traceId',
  'occurredAt',
]);

export interface FrontendErrorIngestInput {
  appId: string;
  origin?: string;
  ip: string;
  rawBytes: number;
  event: FrontendErrorEventDto;
}

interface RateWindow {
  startedAt: number;
  count: number;
}

@Injectable()
export class FrontendErrorLogService {
  private readonly rateWindows = new Map<string, RateWindow>();

  constructor(
    private readonly tenantPrisma: TenantPrismaService,
    private readonly platformPrisma: PlatformPrismaService,
    private readonly tenantContext: TenantContextService,
    private readonly requestContext: RequestContextService,
    private readonly sanitizer: SensitiveDataSanitizer,
    private readonly metrics: MetricsService,
  ) {}

  async ingest(input: FrontendErrorIngestInput): Promise<unknown> {
    this.validateEnvelope(input);
    this.consumeRateLimit(input.ip, input.appId);
    const event = plainToInstance(FrontendErrorEventDto, input.event);
    const tenantId = this.tenantContext.getTenantId();
    const actorDomain = this.actorDomain(input.appId, tenantId);
    const aggregationKey = this.aggregationKey(
      actorDomain,
      tenantId,
      input.appId,
      event.buildVersion,
      event.fingerprint,
    );
    const occurredAt = new Date(event.occurredAt);
    const context = this.requestContext.get();
    const originalBytes = Buffer.byteLength(event.stack || '', 'utf8');
    const stack = event.stack
      ? boundUtf8(String(this.sanitizer.sanitize(event.stack)), 16_384)
      : undefined;
    const common = {
      actorDomain,
      userId: context?.userId,
      username: context?.username
        ? boundUtf8(String(this.sanitizer.sanitize(context.username)), 160)
        : undefined,
      requestId: boundOptional(event.requestId || context?.requestId, 128),
      traceId: boundOptional(event.traceId || context?.traceId, 64),
      aggregationKey,
      fingerprint: event.fingerprint.toLowerCase(),
      message: boundUtf8(String(this.sanitizer.sanitize(event.message)), 2_000),
      stack,
      route: boundOptional(event.route, 512),
      buildVersion: event.buildVersion,
      browser: boundOptional(event.browser, 512),
      firstOccurredAt: occurredAt,
      lastOccurredAt: occurredAt,
      truncated: stack !== undefined && Buffer.byteLength(stack, 'utf8') < originalBytes,
      originalBytes,
    };
    const update = {
      userId: common.userId,
      username: common.username,
      requestId: common.requestId,
      traceId: common.traceId,
      message: common.message,
      stack: common.stack,
      route: common.route,
      browser: common.browser,
      lastOccurredAt: occurredAt,
      occurrenceCount: { increment: 1 },
      truncated: common.truncated,
      originalBytes: common.originalBytes,
    };

    let result: unknown;
    if (actorDomain === 'TENANT') {
      const scopedTenantId = requireTenantId(tenantId);
      result = await this.tenantContext.run({ tenantId: scopedTenantId }, () =>
        this.tenantPrisma.frontendErrorLog.upsert({
          where: { aggregationKey },
          update,
          create: { ...common, tenantId: scopedTenantId },
        }),
      );
    } else {
      result = await this.platformPrisma.frontendErrorLog.upsert({
        where: { aggregationKey },
        update,
        create: { ...common, tenantId: null },
      });
    }
    try {
      this.metrics.recordFrontendError({
        kind: common.message.startsWith('WhiteScreenError:') ? 'white_screen' : 'error',
      });
    } catch {
      // Metrics failures must not reject an already accepted frontend error.
    }
    return result;
  }

  aggregationKey(
    actorDomain: ActorDomain,
    tenantId: number | undefined,
    appId: string,
    buildVersion: string,
    fingerprint: string,
  ): string {
    const scope = actorDomain === 'TENANT' ? `tenant:${requireTenantId(tenantId)}` : actorDomain.toLowerCase();
    return createHash('sha256')
      .update(`${actorDomain}\n${scope}\n${appId}\n${buildVersion}\n${fingerprint}`, 'utf8')
      .digest('hex');
  }

  private validateEnvelope(input: FrontendErrorIngestInput): void {
    if (!Number.isInteger(input.rawBytes) || input.rawBytes < 0 || input.rawBytes > MAX_BODY_BYTES) {
      throw new BadRequestException('前端错误事件不能超过32KiB');
    }
    const allowedApps = envSet('OBSERVABILITY_FRONTEND_APP_IDS');
    if (!input.appId || !allowedApps.has(input.appId)) {
      throw new ForbiddenException('前端应用未授权');
    }
    const allowedOrigins = envSet('OBSERVABILITY_FRONTEND_ORIGINS', process.env.CORS_ORIGINS);
    if (!input.origin || !allowedOrigins.has(input.origin)) {
      throw new ForbiddenException('前端错误来源未授权');
    }
    const allowedBuilds = envSet('OBSERVABILITY_FRONTEND_BUILDS');
    if (allowedBuilds.size > 0 && !allowedBuilds.has(input.event?.buildVersion)) {
      throw new BadRequestException('前端构建版本未授权');
    }
    if (!isRecord(input.event)) {
      throw new BadRequestException('前端错误事件格式无效');
    }
    const unknownKeys = Object.keys(input.event).filter((key) => !ALLOWED_EVENT_KEYS.has(key));
    if (unknownKeys.length > 0) {
      throw new BadRequestException(`前端错误事件包含未允许字段: ${unknownKeys.join(',')}`);
    }
    const dto = plainToInstance(FrontendErrorEventDto, input.event);
    const errors = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });
    if (errors.length > 0) {
      throw new BadRequestException('前端错误事件字段无效');
    }
  }

  private consumeRateLimit(ip: string, appId: string): void {
    const now = Date.now();
    const windowMs = positiveInteger(process.env.FRONTEND_ERROR_RATE_WINDOW_MS, 60_000);
    const limit = positiveInteger(process.env.FRONTEND_ERROR_RATE_LIMIT, 60);
    const key = createHash('sha256').update(`${ip}\n${appId}`, 'utf8').digest('hex');
    const current = this.rateWindows.get(key);
    if (!current || now - current.startedAt >= windowMs) {
      if (this.rateWindows.size >= 10_000) this.evictExpired(now, windowMs);
      this.rateWindows.set(key, { startedAt: now, count: 1 });
      return;
    }
    if (current.count >= limit) {
      throw new HttpException('前端错误上报过于频繁', HttpStatus.TOO_MANY_REQUESTS);
    }
    current.count += 1;
  }

  private evictExpired(now: number, windowMs: number): void {
    for (const [key, value] of this.rateWindows) {
      if (now - value.startedAt >= windowMs) this.rateWindows.delete(key);
    }
    if (this.rateWindows.size >= 10_000) {
      const oldest = this.rateWindows.keys().next().value;
      if (oldest) this.rateWindows.delete(oldest);
    }
  }

  private actorDomain(appId: string, tenantId?: number): ActorDomain {
    if (envSet('OBSERVABILITY_PLATFORM_APP_IDS').has(appId)) return 'PLATFORM';
    return tenantId ? 'TENANT' : 'ANONYMOUS';
  }
}

function envSet(name: string, fallback?: string): Set<string> {
  return new Set((process.env[name] || fallback || '').split(',').map((value) => value.trim()).filter(Boolean));
}

function requireTenantId(value: number | undefined): number {
  if (!Number.isInteger(value) || Number(value) <= 0) throw new Error('TENANT 前端错误缺少有效 tenantId');
  return Number(value);
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function boundOptional(value: string | undefined, maxBytes: number): string | undefined {
  return value ? boundUtf8(value, maxBytes) : undefined;
}

function boundUtf8(value: string, maxBytes: number): string {
  if (Buffer.byteLength(value, 'utf8') <= maxBytes) return value;
  let output = '';
  let bytes = 0;
  for (const character of value) {
    const size = Buffer.byteLength(character, 'utf8');
    if (bytes + size > maxBytes) break;
    output += character;
    bytes += size;
  }
  return output;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
