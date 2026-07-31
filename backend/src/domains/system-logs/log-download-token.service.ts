import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { ActorDomain } from '@prisma/client';
import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_DOWNLOAD_TOKEN_TTL_SECONDS = 300;
const RESOURCE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type LogDownloadKind = 'export' | 'archive';

export interface LogDownloadScope {
  kind: LogDownloadKind;
  resourceId: string;
  actorDomain: ActorDomain;
  tenantId?: number;
}

interface TokenPayload {
  v: 1;
  k: LogDownloadKind;
  r: string;
  d: ActorDomain;
  t?: number;
  i: number;
  e: number;
}

@Injectable()
export class LogDownloadTokenService {
  issue(scope: LogDownloadScope, expiresIn = MAX_DOWNLOAD_TOKEN_TTL_SECONDS): {
    token: string;
    expiresIn: number;
  } {
    this.assertScope(scope);
    if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > MAX_DOWNLOAD_TOKEN_TTL_SECONDS) {
      this.invalid();
    }
    const now = Math.floor(Date.now() / 1_000);
    const payload: TokenPayload = {
      v: 1,
      k: scope.kind,
      r: scope.resourceId,
      d: scope.actorDomain,
      ...(scope.actorDomain === 'TENANT' ? { t: scope.tenantId } : {}),
      i: now,
      e: now + expiresIn,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signed = `v1.${encoded}`;
    const signature = createHmac('sha256', downloadSecret()).update(signed).digest('base64url');
    return { token: `${signed}.${signature}`, expiresIn };
  }

  verify(token: string, expected: Pick<LogDownloadScope, 'kind' | 'resourceId'>): LogDownloadScope {
    if (
      typeof token !== 'string' || token.length > 2_048 ||
      !expected || !['export', 'archive'].includes(expected.kind) || !RESOURCE_ID.test(expected.resourceId)
    ) {
      this.invalid();
    }
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== 'v1') this.invalid();
    const signed = `${parts[0]}.${parts[1]}`;
    const expectedSignature = Buffer.from(
      createHmac('sha256', downloadSecret()).update(signed).digest('base64url'),
    );
    const actualSignature = Buffer.from(parts[2]);
    if (
      actualSignature.length !== expectedSignature.length ||
      !timingSafeEqual(actualSignature, expectedSignature)
    ) {
      this.invalid();
    }

    let decoded: unknown;
    try {
      decoded = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch {
      return this.invalid();
    }
    if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) this.invalid();
    const payload = decoded as TokenPayload;
    const now = Math.floor(Date.now() / 1_000);
    const scope: LogDownloadScope = {
      kind: payload.k,
      resourceId: payload.r,
      actorDomain: payload.d,
      ...(payload.d === 'TENANT' ? { tenantId: payload.t } : {}),
    };
    if (
      payload.v !== 1 ||
      payload.k !== expected.kind ||
      payload.r !== expected.resourceId ||
      !Number.isInteger(payload.i) ||
      !Number.isInteger(payload.e) ||
      payload.i > now + 30 ||
      payload.e <= now ||
      payload.e - payload.i < 1 ||
      payload.e - payload.i > MAX_DOWNLOAD_TOKEN_TTL_SECONDS ||
      (payload.d !== 'TENANT' && payload.t !== undefined)
    ) {
      this.invalid();
    }
    this.assertScope(scope);
    return scope;
  }

  private assertScope(scope: LogDownloadScope): void {
    if (
      !scope ||
      !['export', 'archive'].includes(scope.kind) ||
      !RESOURCE_ID.test(scope.resourceId) ||
      !['TENANT', 'PLATFORM', 'SYSTEM'].includes(scope.actorDomain) ||
      (scope.actorDomain === 'TENANT' && (!Number.isInteger(scope.tenantId) || Number(scope.tenantId) <= 0)) ||
      (scope.actorDomain !== 'TENANT' && scope.tenantId !== undefined)
    ) {
      this.invalid();
    }
  }

  private invalid(): never {
    throw new UnauthorizedException('下载授权无效');
  }
}

function downloadSecret(): string {
  const secret = process.env.LOG_EXPORT_DOWNLOAD_SECRET?.trim();
  if (secret && secret.length >= 32) return secret;
  if (['production', 'staging'].includes(process.env.NODE_ENV || '')) {
    throw new Error('LOG_EXPORT_DOWNLOAD_SECRET 必须配置至少 32 位独立随机密钥');
  }
  return 'development-test-only-log-export-download-secret';
}
