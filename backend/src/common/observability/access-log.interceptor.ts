import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, finalize, tap } from 'rxjs';
import type { ActorDomain } from '@prisma/client';
import { EXCLUDE_ACCESS_LOG_KEY } from './metrics.controller';
import { RequestContextService } from './request-context.service';
import { SensitiveDataSanitizer } from './sensitive-data-sanitizer';
import { StructuredLoggerService } from './structured-logger.service';
import { ApiAccessLogService } from '@/domains/system-logs/api-access-log.service';

const DYNAMIC_SEGMENTS = [
  /^\d+$/,
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  /^[0-9a-f]{16,}$/i,
  /^[A-Za-z0-9_-]{24,}$/,
];
const EXCLUDED_PATHS = [
  /^\/?health(?:\/|$)/,
  /^\/?internal\/metrics(?:\/|$)/,
  /^\/?metrics(?:\/|$)/,
  /^\/?docs(?:[-/]|$)/,
  /^\/?observability\/(?:faro|frontend-errors)(?:\/|$)/,
  /^\/?faro(?:\/|$)/,
  /^\/?system-logs(?:\/|$)/,
  /^\/?platform\/logs(?:\/|$)/,
];
const OMITTED_FILE_BODY = '[OMITTED FILE BODY]';
const FILE_BODY_PATHS = [
  /^\/?files(?:\/|$)/,
  /^\/?upload-records(?:\/|$)/,
];

@Injectable()
export class AccessLogInterceptor implements NestInterceptor {
  constructor(
    private readonly accessLogs: ApiAccessLogService,
    private readonly requestContext: RequestContextService,
    private readonly sanitizer: SensitiveDataSanitizer,
    private readonly logger: StructuredLoggerService,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http' || this.isExcluded(context)) {
      return next.handle();
    }
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const route = normalizeHttpRoute(request);
    if (isExcludedAccessPath(route)) return next.handle();

    const startedAt = new Date();
    const startedHr = process.hrtime.bigint();
    let caughtError: unknown;
    return next.handle().pipe(
      tap({ error: (error) => { caughtError = error; } }),
      finalize(() => this.recordSafely(request, response, route, startedAt, startedHr, caughtError)),
    );
  }

  private recordSafely(
    request: any,
    response: any,
    route: string,
    startedAt: Date,
    startedHr: bigint,
    error: unknown,
  ): void {
    try {
      const endedAt = new Date();
      const duration = Math.max(0, Math.round(Number(process.hrtime.bigint() - startedHr) / 1_000_000));
      const statusCode = errorStatus(error) ?? normalizeStatus(response?.statusCode, 200);
      const context = this.requestContext.get();
      const tenantId = positiveId(request.tenantId ?? context?.tenantId);
      const actorDomain = resolveActorDomain(route, tenantId, context?.actorDomain);
      const requestId = String(request.requestId || context?.requestId || 'unknown').slice(0, 128);
      const traceId = context?.traceId;
      const record = {
        actorDomain,
        tenantId: actorDomain === 'TENANT' ? tenantId : undefined,
        userId: positiveId(request.user?.userId ?? request.user?.sub ?? context?.userId),
        username: this.sanitizeOptionalString(request.user?.username ?? context?.username, 160),
        requestId,
        traceId,
        route,
        method: normalizeMethod(request.method),
        statusCode,
        duration,
        ip: this.sanitizeOptionalString(request.ip || request.socket?.remoteAddress, 128),
        userAgent: this.sanitizeOptionalString(firstHeader(request.headers?.['user-agent']), 512),
        startedAt,
        endedAt,
        slow: duration >= slowThresholdMs(),
      };
      this.accessLogs.enqueue(record);

      const event = this.sanitizer.sanitize({
        event: 'http_access',
        ...record,
        params: request.params,
        query: request.query,
        body: structuredEventBody(request, route),
      });
      this.logger.log(event);
    } catch (observabilityError) {
      try {
        this.logger.warn('访问日志记录失败', { error: observabilityError });
      } catch {
        // 日志链路失败不得改变响应或原始异常。
      }
    }
  }

  private isExcluded(context: ExecutionContext): boolean {
    return Boolean(this.reflector.getAllAndOverride<boolean>(EXCLUDE_ACCESS_LOG_KEY, [
      context.getHandler(),
      context.getClass(),
    ]));
  }

  private sanitizeOptionalString(value: unknown, maxLength: number): string | undefined {
    const bounded = safeOptionalString(value, maxLength);
    return bounded === undefined
      ? undefined
      : safeOptionalString(this.sanitizer.sanitize(bounded), maxLength);
  }
}

function structuredEventBody(request: any, route: string): unknown {
  const path = String(route || '').replace(/^\/api(?=\/|$)/, '');
  const contentType = String(firstHeader(request.headers?.['content-type']) || '').toLowerCase();
  const isFileRoute = FILE_BODY_PATHS.some((pattern) => pattern.test(path));
  const isFileContentType = contentType.startsWith('multipart/form-data')
    || contentType.startsWith('application/octet-stream');
  return isFileRoute || isFileContentType ? OMITTED_FILE_BODY : request.body;
}

export function normalizeHttpRoute(request: any): string {
  const routePath = Array.isArray(request.route?.path) ? request.route.path[0] : request.route?.path;
  if (typeof routePath === 'string') {
    const baseUrl = typeof request.baseUrl === 'string' ? request.baseUrl.replace(/\/$/, '') : '';
    if (!baseUrl || routePath === baseUrl || routePath.startsWith(`${baseUrl}/`)) return routePath || '/';
    return `${baseUrl}${routePath.startsWith('/') ? '' : '/'}${routePath}` || '/';
  }

  const raw = String(request.originalUrl || request.url || request.path || '/').split(/[?#]/, 1)[0];
  const segments = raw.split('/').slice(0, 16).map((segment) => {
    if (!segment || segment.startsWith(':') || segment === '*') return segment;
    return DYNAMIC_SEGMENTS.some((pattern) => pattern.test(segment))
      ? ':id'
      : segment.replace(/[^A-Za-z0-9_.~-]/g, '_').slice(0, 80);
  });
  return segments.join('/') || '/';
}

export function isExcludedAccessPath(route: string): boolean {
  const path = String(route).replace(/^\/api(?=\/|$)/, '');
  return EXCLUDED_PATHS.some((pattern) => pattern.test(path));
}

function resolveActorDomain(
  route: string,
  tenantId?: number,
  contextDomain?: ActorDomain,
): ActorDomain {
  const path = route.replace(/^\/api(?=\/|$)/, '');
  if (/^\/?platform(?:\/|$)/.test(path)) return 'PLATFORM';
  if (tenantId) return 'TENANT';
  return contextDomain === 'SYSTEM' ? 'SYSTEM' : 'ANONYMOUS';
}

function errorStatus(error: unknown): number | undefined {
  if (!error) return undefined;
  if (error instanceof HttpException) return normalizeStatus(error.getStatus(), 500);
  return 500;
}

function normalizeStatus(value: unknown, fallback: number): number {
  const status = Number(value);
  return Number.isInteger(status) && status >= 100 && status <= 599 ? status : fallback;
}

function normalizeMethod(value: unknown): string {
  const method = String(value || 'UNKNOWN').toUpperCase();
  return method.slice(0, 16);
}

function positiveId(value: unknown): number | undefined {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function safeOptionalString(value: unknown, maxLength: number): string | undefined {
  return typeof value === 'string' && value.trim() ? value.slice(0, maxLength) : undefined;
}

function slowThresholdMs(): number {
  const value = Number(process.env.SLOW_REQUEST_THRESHOLD_MS);
  return Number.isFinite(value) && value >= 0 ? value : 1_000;
}
