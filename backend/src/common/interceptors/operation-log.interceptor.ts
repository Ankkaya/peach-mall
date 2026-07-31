import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LogAction } from '@prisma/client';
import { Observable, catchError, from, map, mergeMap, throwError } from 'rxjs';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { AuditDeliveryService } from '../observability/audit/audit-delivery.service';
import { AuditEventFactory } from '../observability/audit/audit-event.factory';
import {
  AUDIT_METADATA_KEY,
  AuditEventInput,
  AuditMetadata,
} from '../observability/audit/audit.types';
import { StructuredLoggerService } from '../observability/structured-logger.service';
import { EXCLUDE_AUDIT_LOG_KEY } from '../observability/metrics.controller';

@Injectable()
export class OperationLogInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly eventFactory: AuditEventFactory,
    private readonly delivery: AuditDeliveryService,
    private readonly tenantContext: TenantContextService,
    private readonly logger: StructuredLoggerService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (this.reflector.getAllAndOverride<boolean>(EXCLUDE_AUDIT_LOG_KEY, [
      context.getHandler(),
      context.getClass(),
    ])) {
      return next.handle();
    }
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const path = this.getRequestPath(request);
    const method = String(request.method || '').toUpperCase();
    const explicitMetadata = this.reflector.getAllAndOverride<AuditMetadata>(
      AUDIT_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!this.shouldLog(method, path, explicitMetadata !== undefined)) {
      return next.handle();
    }

    const metadata = explicitMetadata || this.inferMetadata(method, path);
    const startedAt = Date.now();

    return next.handle().pipe(
      mergeMap((result) => from(this.accept({
        request,
        response,
        path,
        method,
        metadata,
        startedAt,
        success: true,
        result,
      })).pipe(map(() => result))),
      catchError((error) => from(this.accept({
        request,
        response,
        path,
        method,
        metadata,
        startedAt,
        success: false,
        error,
      })).pipe(mergeMap(() => throwError(() => error)))),
    );
  }

  private async accept(input: {
    request: any;
    response: any;
    path: string;
    method: string;
    metadata: AuditMetadata;
    startedAt: number;
    success: boolean;
    result?: unknown;
    error?: unknown;
  }): Promise<void> {
    // 成功的 critical 事件必须由业务事务 append outbox，不能降级为普通队列语义。
    if (input.success && input.metadata.critical) {
      return;
    }

    try {
      const tenantId = this.tenantContext.getTenantId();
      const eventInput: AuditEventInput = {
        actorDomain: this.actorDomain(input.path, tenantId),
        tenantId: this.isPlatformPath(input.path) ? undefined : tenantId,
        actorId: input.request.user?.userId ?? input.request.user?.sub,
        username: input.request.user?.username,
        requestId: input.request.requestId,
        success: input.success,
        params: input.request.params,
        body: input.request.body,
        result: input.result,
        afterValue: input.result,
        source: 'HTTP',
        description: `${input.method} ${input.path}`,
        method: input.method,
        path: input.path,
        ip: input.request.ip,
        userAgent: input.request.headers?.['user-agent'],
        statusCode: this.statusCode(input.response, input.error),
        duration: Date.now() - input.startedAt,
        error: input.error,
      };
      await this.delivery.enqueue(this.eventFactory.create(eventInput, input.metadata));
    } catch (auditError) {
      this.safeLog(auditError, input.request.requestId);
    }
  }

  private shouldLog(method: string, path: string, hasExplicitMetadata: boolean): boolean {
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      return false;
    }
    const normalized = this.stripApiPrefix(path);
    if ([
      /^\/?system-logs(?:\/|$)/,
      /^\/?platform\/logs(?:\/|$)/,
    ].some((pattern) => pattern.test(normalized))) {
      return hasExplicitMetadata;
    }
    return ![
      /^\/?auth(?:\/|$)/,
      /^\/?platform\/auth(?:\/|$)/,
      /^\/?files(?:\/|$)/,
      /^\/?upload-records(?:\/|$)/,
      /^\/?health(?:\/|$)/,
      /^\/?internal\/metrics(?:\/|$)/,
      /^\/?metrics(?:\/|$)/,
      /^\/?public-key(?:\/|$)/,
    ].some((pattern) => pattern.test(normalized));
  }

  private inferMetadata(method: string, path: string): AuditMetadata {
    const module = this.inferModule(path);
    const action = this.inferAction(method);
    return {
      module,
      action,
      semanticAction: `${action}_${module.toUpperCase()}`,
      targetType: module,
      targetId: 'params.id',
      captureDiff: false,
      critical: false,
    };
  }

  private inferAction(method: string): LogAction {
    if (method === 'POST') return LogAction.CREATE;
    if (method === 'PUT' || method === 'PATCH') return LogAction.UPDATE;
    if (method === 'DELETE') return LogAction.DELETE;
    return LogAction.OTHER;
  }

  private inferModule(path: string): string {
    const segments = this.stripApiPrefix(path).split('/').filter(Boolean);
    const index = segments[0] === 'platform' ? 1 : 0;
    const raw = segments[index] || 'unknown';
    return raw.endsWith('s') ? raw.slice(0, -1) : raw;
  }

  private actorDomain(path: string, tenantId?: number) {
    if (this.isPlatformPath(path)) return 'PLATFORM' as const;
    if (tenantId) return 'TENANT' as const;
    return 'ANONYMOUS' as const;
  }

  private statusCode(response: any, error?: any): number {
    if (error) {
      const status = typeof error.getStatus === 'function'
        ? error.getStatus()
        : error.status ?? error.statusCode;
      const numericStatus = Number(status);
      return Number.isInteger(numericStatus) && numericStatus >= 400 && numericStatus <= 599
        ? numericStatus
        : 500;
    }
    const status = Number(response?.statusCode);
    return Number.isInteger(status) && status >= 100 && status <= 599 ? status : 200;
  }

  private getRequestPath(request: any): string {
    const rawPath = request.originalUrl || request.url || request.path || '/';
    return String(rawPath).split(/[?#]/, 1)[0] || '/';
  }

  private stripApiPrefix(path: string): string {
    return path.replace(/^\/api(?=\/|$)/, '');
  }

  private isPlatformPath(path: string): boolean {
    return /^\/?platform(?:\/|$)/.test(this.stripApiPrefix(path));
  }

  private safeLog(error: unknown, requestId?: string): void {
    try {
      this.logger.error({ message: '操作审计可靠接收失败', error, requestId });
    } catch {
      // 普通审计和日志失败都不能改变原业务结果或错误。
    }
  }
}
