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
    const status = normalizeStatus(exception instanceof HttpException ? exception.getStatus() : 500);
    const context = this.requestContext.get();
    const requestId = String(request?.requestId || context?.requestId || 'unknown').slice(0, 128);
    const traceId = context?.traceId;
    const exceptionClass = exceptionClassName(exception);
    const stack = exceptionStack(exception);
    const fingerprint = fingerprintException(exceptionClass, stack);
    const tenantId = positiveId(request?.tenantId ?? context?.tenantId);
    const actorDomain = actorDomainFor(requestPath(request), tenantId, context?.actorDomain);
    const internalMessage = exceptionMessage(exception);

    await this.recordSafely({
      actorDomain,
      tenantId: actorDomain === 'TENANT' ? tenantId : undefined,
      userId: positiveId(request?.user?.userId ?? request?.user?.sub ?? context?.userId),
      username: request?.user?.username ?? context?.username,
      requestId,
      traceId,
      fingerprint,
      exceptionClass,
      message: internalMessage,
      exceptionStack: stack,
      route: normalizeHttpRoute(request),
      method: String(request?.method || '').toUpperCase().slice(0, 16) || undefined,
      statusCode: status,
      occurredAt: new Date(),
    });
    this.recordMetricsSafely(exceptionClass);
    this.logSafely({
      event: 'api_error',
      requestId,
      traceId,
      actorDomain,
      tenantId,
      fingerprint,
      exceptionClass,
      statusCode: status,
      message: internalMessage,
      stack,
    });

    response.status(status).json({
      code: status,
      message: status >= 500 ? '服务器内部错误' : clientMessage(exception),
      data: null,
      path: requestPath(request),
      timestamp: new Date().toISOString(),
      requestId,
    });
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

function exceptionClassName(exception: unknown): string {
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

function exceptionMessage(exception: unknown): string {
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

function clientMessage(exception: unknown): string {
  return exceptionMessage(exception) || '请求异常';
}

function requestPath(request: any): string {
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

function normalizeStatus(value: unknown): number {
  const status = Number(value);
  return Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
