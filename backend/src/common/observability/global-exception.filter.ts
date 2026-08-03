import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { ActorDomain } from '@prisma/client';
import { ApiErrorLogService } from '@/domains/system-logs/api-error-log.service';
import { MetricsService } from './metrics.service';
import { RequestContextService } from './request-context.service';
import { StructuredLoggerService } from './structured-logger.service';
import { normalizeHttpRoute } from './access-log.interceptor';

export interface ExceptionEvent {
  event: 'api_error';
  actorDomain: ActorDomain;
  tenantId?: number;
  userId?: number;
  username?: string;
  requestId: string;
  traceId?: string;
  fingerprint: string;
  exceptionClass: string;
  statusCode: number;
  message: string;
  stack?: string;
  route: string;
  path: string;
  method?: string;
  occurredAt: Date;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(
    private readonly errorLogs: ApiErrorLogService,
    private readonly requestContext: RequestContextService,
    private readonly metrics: MetricsService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
    const http = host.switchToHttp();
    const request = http.getRequest();
    const response = http.getResponse();
    const event = buildExceptionEvent(exception, request, this.requestContext.get());

    await this.recordSafely({
      actorDomain: event.actorDomain,
      tenantId: event.actorDomain === 'TENANT' ? event.tenantId : undefined,
      userId: event.userId,
      username: event.username,
      requestId: event.requestId,
      traceId: event.traceId,
      fingerprint: event.fingerprint,
      exceptionClass: event.exceptionClass,
      message: event.message,
      exceptionStack: event.stack,
      route: event.route,
      method: event.method,
      statusCode: event.statusCode,
      occurredAt: event.occurredAt,
    });
    this.recordMetricsSafely(event.exceptionClass);
    this.logSafely(event);
    writeExceptionResponse(response, event, exception);
  }

  private async recordSafely(input: Parameters<ApiErrorLogService['record']>[0]): Promise<void> {
    try {
      await this.errorLogs.record(input);
    } catch (error) {
      this.logSafely({
        event: 'api_error_persistence_failed',
        error,
        requestId: input.requestId,
      });
    }
  }

  private recordMetricsSafely(exceptionClass: string): void {
    try {
      this.metrics.recordError({ errorClass: exceptionClass });
    } catch {
      // 指标故障不得覆盖异常响应。
    }
  }

  private logSafely(event: unknown): void {
    try {
      this.logger.error(event);
    } catch {
      // 日志故障不得覆盖异常响应。
    }
  }
}

export function buildExceptionEvent(
  exception: unknown,
  request: any,
  context?: {
    requestId?: string;
    traceId?: string;
    actorDomain?: ActorDomain;
    tenantId?: number;
    userId?: number;
    username?: string;
  },
): ExceptionEvent {
  const statusCode = normalizeStatus(exception instanceof HttpException ? exception.getStatus() : 500);
  const requestId = String(request?.requestId || context?.requestId || 'unknown').slice(0, 128);
  const stack = exceptionStack(exception);
  const exceptionClass = exceptionClassName(exception);
  const path = requestPath(request);
  const tenantId = positiveId(request?.tenantId ?? context?.tenantId);
  const actorDomain = actorDomainFor(path, tenantId, context?.actorDomain);

  return {
    event: 'api_error',
    actorDomain,
    tenantId,
    userId: positiveId(request?.user?.userId ?? request?.user?.sub ?? context?.userId),
    username: request?.user?.username ?? context?.username,
    requestId,
    traceId: context?.traceId,
    fingerprint: fingerprintException(exceptionClass, stack),
    exceptionClass,
    statusCode,
    message: exceptionMessage(exception),
    stack,
    route: normalizeHttpRoute(request),
    path,
    method: String(request?.method || '').toUpperCase().slice(0, 16) || undefined,
    occurredAt: new Date(),
  };
}

export function writeExceptionResponse(
  response: any,
  event: ExceptionEvent,
  exception?: unknown,
): void {
  response.status(event.statusCode).json({
    code: event.statusCode,
    message: event.statusCode >= 500
      ? '服务器内部错误'
      : clientMessage(exception === undefined ? event.message : exception),
    data: null,
    path: event.path,
    timestamp: new Date().toISOString(),
    requestId: event.requestId,
  });
}

export function fingerprintException(exceptionClass: string, stack: string | undefined): string {
  const frames = String(stack || '')
    .split('\n')
    .slice(1)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('at '));
  const applicationFrame = frames.find((line) =>
    !line.includes('node_modules')
      && !line.includes('node:internal')
      && !line.includes('(internal/')
      && !line.includes('/internal/'),
  ) || frames[0] || 'no-application-frame';
  return createHash('sha256')
    .update(`${exceptionClass}\n${applicationFrame}`, 'utf8')
    .digest('hex');
}

export function exceptionClassName(exception: unknown): string {
  if (exception instanceof Error) return exception.constructor?.name || exception.name || 'Error';
  if (typeof exception === 'object' && exception !== null && 'name' in exception) {
    return String(exception.name || 'UnknownError').slice(0, 160);
  }
  return 'UnknownError';
}

function exceptionStack(exception: unknown): string | undefined {
  if (exception instanceof Error) return exception.stack;
  if (typeof exception === 'object' && exception !== null && 'stack' in exception) {
    return typeof exception.stack === 'string' ? exception.stack : undefined;
  }
  return undefined;
}

export function exceptionMessage(exception: unknown): string {
  if (exception instanceof HttpException) {
    const response = exception.getResponse();
    if (typeof response === 'string') return response;
    if (isRecord(response) && 'message' in response) {
      const message = response.message;
      if (Array.isArray(message)) return message.map(String).join('；');
      if (message !== undefined) return String(message);
    }
  }
  return exception instanceof Error ? exception.message : String(exception || '未知异常');
}

export function clientMessage(exception: unknown): string {
  return exceptionMessage(exception) || '请求异常';
}

export function requestPath(request: any): string {
  return String(request?.originalUrl || request?.url || request?.path || '/')
    .split(/[?#]/, 1)[0]
    .slice(0, 512) || '/';
}

function actorDomainFor(path: string, tenantId?: number, domain?: ActorDomain): ActorDomain {
  const normalized = path.replace(/^\/api(?=\/|$)/, '');
  if (/^\/?platform(?:\/|$)/.test(normalized)) return 'PLATFORM';
  if (tenantId) return 'TENANT';
  return domain === 'SYSTEM' ? 'SYSTEM' : 'ANONYMOUS';
}

function positiveId(value: unknown): number | undefined {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

export function normalizeStatus(value: unknown): number {
  const status = Number(value);
  return Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
