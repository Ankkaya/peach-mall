import {
  Controller,
  ForbiddenException,
  Get,
  Req,
  Res,
  SetMetadata,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { MetricsService } from './metrics.service';

export const EXCLUDE_ACCESS_LOG_KEY = 'observability:exclude-access-log';
export const EXCLUDE_AUDIT_LOG_KEY = 'observability:exclude-audit-log';

type HeaderValue = string | string[] | undefined;

@SetMetadata(EXCLUDE_ACCESS_LOG_KEY, true)
@SetMetadata(EXCLUDE_AUDIT_LOG_KEY, true)
@Controller('internal')
export class MetricsController {
  constructor(private readonly metricsService: MetricsService) {}

  @Get('metrics')
  async getMetrics(@Req() request: any, @Res() response: any): Promise<void> {
    if (!this.isAuthorized(request)) {
      throw new ForbiddenException('无权访问内部指标');
    }

    response.setHeader('Content-Type', this.metricsService.contentType);
    response.send(await this.metricsService.metrics());
  }

  private isAuthorized(request: any): boolean {
    const remoteAddress = request.socket?.remoteAddress
      || request.connection?.remoteAddress
      || '';
    const arrivedThroughProxy = Boolean(
      this.firstHeader(request.headers?.forwarded)
      || this.firstHeader(request.headers?.['x-forwarded-for'])
      || this.firstHeader(request.headers?.['x-real-ip']),
    );

    if (!arrivedThroughProxy && isInternalNetworkAddress(remoteAddress)) {
      return true;
    }

    const configuredToken = process.env.INTERNAL_METRICS_TOKEN || '';
    const suppliedToken = this.firstHeader(request.headers?.['x-internal-metrics-token'])
      || this.bearerToken(this.firstHeader(request.headers?.authorization));

    return configuredToken.length >= 32
      && constantTimeTokenEquals(configuredToken, suppliedToken || '');
  }

  private firstHeader(value: HeaderValue): string | undefined {
    return Array.isArray(value) ? value[0] : value;
  }

  private bearerToken(authorization: string | undefined): string | undefined {
    const match = authorization?.match(/^Bearer\s+(.+)$/i);
    return match?.[1];
  }
}

export function constantTimeTokenEquals(expected: string, supplied: string): boolean {
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  const suppliedDigest = createHash('sha256').update(supplied, 'utf8').digest();
  return timingSafeEqual(expectedDigest, suppliedDigest);
}

export function isInternalNetworkAddress(address: string): boolean {
  const normalized = String(address || '')
    .trim()
    .replace(/^::ffff:/i, '')
    .toLowerCase();

  if (normalized === '::1' || normalized === 'localhost') {
    return true;
  }

  if (normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:')) {
    return true;
  }

  const octets = normalized.split('.').map(Number);
  if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
    return false;
  }

  return octets[0] === 10
    || octets[0] === 127
    || (octets[0] === 192 && octets[1] === 168)
    || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31);
}
