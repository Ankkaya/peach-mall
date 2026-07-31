import { Injectable } from '@nestjs/common';
import type { ActorDomain } from '@prisma/client';
import { createHash } from 'node:crypto';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { SensitiveDataSanitizer } from '@/common/observability/sensitive-data-sanitizer';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';

const MAX_STACK_BYTES = 64 * 1024;

export interface ApiErrorRecordInput {
  actorDomain: ActorDomain;
  tenantId?: number;
  userId?: number;
  username?: string;
  requestId?: string;
  traceId?: string;
  fingerprint: string;
  exceptionClass: string;
  message: string;
  exceptionStack?: string;
  route?: string;
  method?: string;
  statusCode?: number;
  occurredAt: Date;
}

@Injectable()
export class ApiErrorLogService {
  constructor(
    private readonly tenantPrisma: TenantPrismaService,
    private readonly platformPrisma: PlatformPrismaService,
    private readonly tenantContext: TenantContextService,
    private readonly sanitizer: SensitiveDataSanitizer,
  ) {}

  async record(input: ApiErrorRecordInput): Promise<unknown> {
    const aggregationKey = this.aggregationKey(
      input.actorDomain,
      input.tenantId,
      input.fingerprint,
    );
    const originalBytes = Buffer.byteLength(input.exceptionStack || '', 'utf8');
    const sanitizedStack = typeof input.exceptionStack === 'string'
      ? String(this.sanitizer.sanitize(input.exceptionStack))
      : undefined;
    const exceptionStack = sanitizedStack
      ? boundUtf8(sanitizedStack, MAX_STACK_BYTES)
      : undefined;
    const message = boundUtf8(String(this.sanitizer.sanitize(input.message)), 4_000);
    const shared = {
      actorDomain: input.actorDomain,
      userId: input.userId,
      username: sanitizedOptional(this.sanitizer, input.username, 160),
      requestId: boundOptional(input.requestId, 128),
      traceId: boundOptional(input.traceId, 64),
      aggregationKey,
      fingerprint: boundUtf8(input.fingerprint, 128),
      exceptionClass: boundUtf8(String(this.sanitizer.sanitize(input.exceptionClass)), 160),
      message,
      exceptionStack,
      route: boundOptional(input.route, 512),
      method: boundOptional(input.method, 16),
      statusCode: input.statusCode,
      firstOccurredAt: input.occurredAt,
      lastOccurredAt: input.occurredAt,
      truncated: exceptionStack !== undefined
        && Buffer.byteLength(exceptionStack, 'utf8') < originalBytes,
      originalBytes,
    };
    const update = {
      userId: shared.userId,
      username: shared.username,
      requestId: shared.requestId,
      traceId: shared.traceId,
      message: shared.message,
      exceptionStack: shared.exceptionStack,
      route: shared.route,
      method: shared.method,
      statusCode: shared.statusCode,
      lastOccurredAt: input.occurredAt,
      occurrenceCount: { increment: 1 },
      truncated: shared.truncated,
      originalBytes: shared.originalBytes,
    };

    if (input.actorDomain === 'TENANT') {
      const tenantId = requireTenantId(input.tenantId);
      return this.tenantContext.run({ tenantId }, () =>
        this.tenantPrisma.apiErrorLog.upsert({
          where: { aggregationKey },
          update,
          create: { ...shared, tenantId },
        }),
      );
    }
    return this.platformPrisma.apiErrorLog.upsert({
      where: { aggregationKey },
      update,
      create: { ...shared, tenantId: null },
    });
  }

  aggregationKey(actorDomain: ActorDomain, tenantId: number | undefined, fingerprint: string): string {
    const scope = actorDomain === 'TENANT' ? `tenant:${requireTenantId(tenantId)}` : actorDomain.toLowerCase();
    return createHash('sha256')
      .update(`${actorDomain}\n${scope}\n${fingerprint}`, 'utf8')
      .digest('hex');
  }
}

function requireTenantId(value: number | undefined): number {
  if (!Number.isInteger(value) || Number(value) <= 0) {
    throw new Error('TENANT 异常日志缺少有效 tenantId');
  }
  return Number(value);
}

function boundOptional(value: string | undefined, maxBytes: number): string | undefined {
  return value ? boundUtf8(value, maxBytes) : undefined;
}

function sanitizedOptional(
  sanitizer: SensitiveDataSanitizer,
  value: string | undefined,
  maxBytes: number,
): string | undefined {
  return value ? boundUtf8(String(sanitizer.sanitize(value)), maxBytes) : undefined;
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
