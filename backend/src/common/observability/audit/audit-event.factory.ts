import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { boundedJson } from '../bounded-json';
import { RequestContextService } from '../request-context.service';
import { SensitiveDataSanitizer } from '../sensitive-data-sanitizer';
import { JsonDiffService } from './json-diff.service';
import {
  AUDIT_VALUE_MAX_BYTES,
  AuditEnvelope,
  AuditEventInput,
  AuditMetadata,
} from './audit.types';

@Injectable()
export class AuditEventFactory {
  constructor(
    private readonly requestContext: RequestContextService,
    private readonly sanitizer: SensitiveDataSanitizer,
    private readonly jsonDiff: JsonDiffService,
  ) {}

  create(input: AuditEventInput, metadata: AuditMetadata): AuditEnvelope {
    const context = this.requestContext.get();
    const actorDomain = input.actorDomain || context?.actorDomain || 'ANONYMOUS';
    const matchingContext = !input.actorDomain || input.actorDomain === context?.actorDomain;
    const before = metadata.captureDiff
      ? this.boundValue(input.beforeValue)
      : undefined;
    const afterSource = input.afterValue === undefined ? input.result : input.afterValue;
    const after = metadata.captureDiff
      ? this.boundValue(afterSource)
      : undefined;
    const body = boundedJson(input.body, AUDIT_VALUE_MAX_BYTES);
    const error = input.error === undefined
      ? undefined
      : boundedJson(this.normalizeError(input.error), AUDIT_VALUE_MAX_BYTES);
    const valueOriginalBytes = Math.max(
      before?.originalBytes || 0,
      after?.originalBytes || 0,
      body.originalBytes,
      error?.originalBytes || 0,
    );
    const truncated = [before, after, body, error].some((part) => part?.truncated);

    return {
      eventId: randomUUID(),
      actorDomain,
      tenantId: actorDomain === 'TENANT' ? input.tenantId ?? context?.tenantId : undefined,
      actorId: input.actorId ?? (matchingContext ? context?.userId : undefined),
      username: input.username ?? (matchingContext ? context?.username : undefined),
      requestId: input.requestId || context?.requestId || randomUUID(),
      traceId: input.traceId || context?.traceId,
      module: metadata.module,
      action: metadata.action,
      semanticAction: metadata.semanticAction,
      targetType: metadata.targetType,
      targetId: this.resolveTargetId(metadata.targetId, input),
      success: input.success,
      beforeValue: before?.value,
      afterValue: after?.value,
      diff: metadata.captureDiff
        ? this.jsonDiff.diff(input.beforeValue, afterSource, metadata.excludePaths)
        : undefined,
      source: input.source || 'HTTP',
      description: this.safeString(input.description),
      method: this.safeString(input.method),
      path: this.safeString(input.path),
      ip: this.safeString(input.ip),
      userAgent: this.safeString(input.userAgent),
      statusCode: input.statusCode,
      duration: input.duration,
      requestBody: body.text,
      error: error?.text,
      truncated,
      originalBytes: truncated ? valueOriginalBytes : undefined,
      occurredAt: new Date().toISOString(),
    };
  }

  private boundValue(value: unknown) {
    return boundedJson(value, AUDIT_VALUE_MAX_BYTES);
  }

  private resolveTargetId(selector: string | undefined, input: AuditEventInput): string | undefined {
    if (!selector) {
      return this.safeString(input.params?.id);
    }
    if (!/^(params|body|result)(?:\.[A-Za-z0-9_-]+)+$/.test(selector)) {
      return undefined;
    }

    const root: Record<string, unknown> = {
      params: input.params,
      body: input.body,
      result: input.result,
    };
    let value: unknown = root;
    for (const segment of selector.split('.')) {
      if (typeof value !== 'object' || value === null) {
        return undefined;
      }
      value = (value as Record<string, unknown>)[segment];
    }
    return this.safeString(value);
  }

  private safeString(value: unknown): string | undefined {
    if (value === undefined || value === null) {
      return undefined;
    }
    const safe = this.sanitizer.sanitize(String(value));
    return typeof safe === 'string' ? safe : undefined;
  }

  private normalizeError(error: unknown): unknown {
    if (error instanceof Error) {
      const statusSource = error as Error & { status?: unknown; statusCode?: unknown; response?: unknown };
      return {
        name: error.name,
        message: error.message,
        status: statusSource.status ?? statusSource.statusCode,
        response: statusSource.response,
      };
    }
    return error;
  }
}
