import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_CLOCK_SKEW_SECONDS = 300;

/**
 * Verifies the application-level callback envelope before any tenant-scoped
 * mutation runs. Provider-specific adapters can produce the same envelope
 * after validating their native WeChat/Alipay signature.
 */
@Injectable()
export class PaymentCallbackVerifierService {
  verify(
    tenantId: number,
    token: string,
    timestampHeader: string | undefined,
    signatureHeader: string | undefined,
    body: Record<string, unknown>,
  ): void {
    const timestamp = Number(timestampHeader);
    const signature = signatureHeader?.trim().toLowerCase() ?? '';
    if (!Number.isInteger(timestamp) || !/^[a-f0-9]{64}$/.test(signature)) {
      throw new UnauthorizedException('支付回调签名无效');
    }
    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - timestamp) > MAX_CLOCK_SKEW_SECONDS) {
      throw new UnauthorizedException('支付回调已过期');
    }

    const secret = this.resolveSecret(tenantId);
    const message = `${timestamp}.${token}.${canonicalJson(body)}`;
    const expected = createHmac('sha256', secret).update(message).digest();
    const actual = Buffer.from(signature, 'hex');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new UnauthorizedException('支付回调签名无效');
    }
  }

  private resolveSecret(tenantId: number): string {
    let mapped: unknown;
    const raw = process.env.PAYMENT_CALLBACK_SECRETS_JSON?.trim();
    if (raw) {
      try {
        mapped = (JSON.parse(raw) as Record<string, unknown>)[String(tenantId)];
      } catch {
        throw new UnauthorizedException('支付回调密钥配置无效');
      }
    }
    const secret = String(mapped ?? process.env.PAYMENT_CALLBACK_SECRET ?? '').trim();
    if (secret.length < 32) {
      throw new UnauthorizedException('支付回调密钥未配置');
    }
    return secret;
  }
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(',')}}`;
}

export function signPaymentCallbackForTest(
  secret: string,
  token: string,
  timestamp: number,
  body: Record<string, unknown>,
): string {
  return createHmac('sha256', secret)
    .update(`${timestamp}.${token}.${canonicalJson(body)}`)
    .digest('hex');
}
