import { SensitiveDataSanitizer } from './sensitive-data-sanitizer';

const SAFE_LOG_FIELDS = new Set([
  'id', 'eventId', 'archiveId', 'actorDomain', 'tenantId', 'userId', 'actorId',
  'platformUserId', 'username', 'requestId', 'traceId', 'action', 'semanticAction',
  'source', 'success', 'module', 'target', 'targetId', 'targetType', 'description',
  'method', 'path', 'route', 'ip', 'userAgent', 'statusCode', 'duration', 'diff',
  'beforeValue', 'afterValue', 'truncated', 'originalBytes', 'error', 'type',
  'reasonCode', 'message', 'startedAt', 'endedAt', 'slow', 'fingerprint',
  'exceptionClass', 'exceptionStack', 'firstOccurredAt', 'lastOccurredAt',
  'occurrenceCount', 'processStatus', 'processedByUserId', 'processNote', 'processedAt',
  'stack', 'buildVersion', 'browser', 'jobName', 'trigger', 'status', 'attempt',
  'finishedAt', 'result', 'ruleName', 'severity', 'labels', 'annotations', 'lifecycle',
  'startsAt', 'resolvedAt', 'acknowledgedAt', 'acknowledgedByUserId',
  'acknowledgeNote', 'notificationStatus', 'repeatCount', 'logType', 'rangeStart',
  'rangeEnd', 'recordCount', 'sha256', 'formatVersion', 'verifiedAt',
  'createdByUserId', 'createdAt', 'updatedAt',
]);

export function serializeManagedLog(
  value: unknown,
  sanitizer: SensitiveDataSanitizer,
  additions: Record<string, unknown> = {},
): Record<string, unknown> {
  const row = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const allowlisted: Record<string, unknown> = {};
  for (const [key, field] of Object.entries({ ...row, ...additions })) {
    if (SAFE_LOG_FIELDS.has(key)) allowlisted[key] = field;
  }
  const sanitized = sanitizer.sanitize(allowlisted) as Record<string, unknown>;
  const requestId = safeRequestId(row.requestId);
  const traceId = safeTraceId(row.traceId);
  if (row.requestId !== undefined && !requestId) delete sanitized.requestId;
  if (row.traceId !== undefined && !traceId) delete sanitized.traceId;
  if (requestId || traceId) {
    sanitized.grafana = {
      ...(requestId ? { requestId } : {}),
      ...(traceId ? { traceId } : {}),
    };
  }
  return sanitized;
}

function safeRequestId(value: unknown): string | undefined {
  return typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(value) ? value : undefined;
}

function safeTraceId(value: unknown): string | undefined {
  return typeof value === 'string' && /^[a-f0-9]{32}$/i.test(value) ? value : undefined;
}
