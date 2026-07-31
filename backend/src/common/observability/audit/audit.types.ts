import { LogAction, Prisma } from '@prisma/client';
import { ActorDomain } from '../request-context.types';

export const AUDIT_METADATA_KEY = Symbol('audit:metadata');
export const AUDIT_QUEUE = Symbol('AUDIT_QUEUE');
export const AUDIT_BULLMQ_CONNECTION = Symbol('AUDIT_BULLMQ_CONNECTION');
// BullMQ 6 禁止 queue name 包含冒号；prefix + name 仍生成
// `observability:audit:*` Redis key 命名空间。
export const AUDIT_QUEUE_LOGICAL_NAME = 'observability:audit';
export const AUDIT_QUEUE_PREFIX = 'observability';
export const AUDIT_QUEUE_NAME = 'audit';
export const AUDIT_VALUE_MAX_BYTES = 16 * 1024;
export const AUDIT_ENVELOPE_MAX_BYTES = 64 * 1024;

export interface AuditMetadata {
  module: string;
  action: LogAction;
  semanticAction: string;
  targetType: string;
  targetId?: string;
  captureDiff?: boolean;
  critical?: boolean;
  excludePaths?: string[];
}

export interface AuditEnvelope {
  eventId: string;
  actorDomain: ActorDomain;
  tenantId?: number;
  actorId?: number;
  username?: string;
  requestId: string;
  traceId?: string;
  module: string;
  action: LogAction;
  semanticAction: string;
  targetType: string;
  targetId?: string;
  success: boolean;
  beforeValue?: unknown;
  afterValue?: unknown;
  diff?: Record<string, { before: unknown; after: unknown }>;
  source?: string;
  description?: string;
  method?: string;
  path?: string;
  ip?: string;
  userAgent?: string;
  statusCode?: number;
  duration?: number;
  requestBody?: string;
  error?: string;
  truncated?: boolean;
  originalBytes?: number;
  occurredAt: string;
}

export interface AuditEventInput {
  actorDomain?: ActorDomain;
  tenantId?: number;
  actorId?: number;
  username?: string;
  requestId?: string;
  traceId?: string;
  success: boolean;
  params?: Record<string, unknown>;
  body?: unknown;
  result?: unknown;
  beforeValue?: unknown;
  afterValue?: unknown;
  source?: string;
  description?: string;
  method?: string;
  path?: string;
  ip?: string;
  userAgent?: string;
  statusCode?: number;
  duration?: number;
  error?: unknown;
}

export interface AuditQueueLike {
  add(
    name: string,
    data: AuditEnvelope,
    options: Record<string, unknown>,
  ): Promise<unknown>;
  close?(): Promise<void>;
}

export interface AuditDeliveryResult {
  acceptedBy: 'redis' | 'postgresql';
}

export type AuditTransactionClient = {
  auditOutbox: {
    create(args: Prisma.AuditOutboxCreateArgs): unknown;
  };
};
