import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, finalize, tap } from 'rxjs';
import { EXCLUDE_ACCESS_LOG_KEY } from './metrics.controller';
import { MetricsService } from './metrics.service';
import { StructuredLoggerService } from './structured-logger.service';

@Injectable()
export class HttpMetricsInterceptor implements NestInterceptor {
  constructor(
    private readonly metrics: MetricsService,
    private readonly reflector: Reflector,
    private readonly logger: StructuredLoggerService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (this.isExcluded(context)) {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const startedAt = process.hrtime.bigint();
    let errorStatus: number | undefined;

    return next.handle().pipe(
      tap({
        error: (error) => {
          errorStatus = this.errorStatus(error);
        },
      }),
      finalize(() => {
        this.observeSafely(request, response, errorStatus, startedAt);
      }),
    );
  }

  private observeSafely(
    request: any,
    response: any,
    errorStatus: number | undefined,
    startedAt: bigint,
  ): void {
    try {
      const elapsedNanoseconds = process.hrtime.bigint() - startedAt;
      this.metrics.observeHttp({
        method: request.method,
        route: this.routeTemplate(request),
        statusCode: errorStatus || response.statusCode || 500,
        durationMs: Number(elapsedNanoseconds) / 1_000_000,
      });
    } catch {
      try {
        this.logger.warn(
          'HTTP 指标记录失败',
          { errorClass: 'METRICS_OBSERVATION_ERROR' },
        );
      } catch {
        // 可观测性故障不得改变业务响应或原始异常。
      }
    }
  }

  private isExcluded(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    return Boolean(this.reflector.getAllAndOverride<boolean>(EXCLUDE_ACCESS_LOG_KEY, targets));
  }

  private routeTemplate(request: any): string {
    const routePath = Array.isArray(request.route?.path)
      ? request.route.path[0]
      : request.route?.path;
    if (typeof routePath !== 'string') {
      return 'unknown';
    }

    const baseUrl = typeof request.baseUrl === 'string'
      ? request.baseUrl.replace(/\/$/, '')
      : '';
    if (!baseUrl || routePath.startsWith(`${baseUrl}/`) || routePath === baseUrl) {
      return routePath;
    }

    return `${baseUrl}${routePath.startsWith('/') ? '' : '/'}${routePath}`;
  }

  private errorStatus(error: unknown): number {
    if (error instanceof HttpException) {
      return error.getStatus();
    }

    if (typeof error === 'object' && error !== null) {
      const candidate = 'status' in error
        ? Number(error.status)
        : 'statusCode' in error
          ? Number(error.statusCode)
          : Number.NaN;
      if (Number.isInteger(candidate) && candidate >= 400 && candidate <= 599) {
        return candidate;
      }
    }

    return 500;
  }
}
