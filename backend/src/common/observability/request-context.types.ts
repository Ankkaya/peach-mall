export type ActorDomain = 'TENANT' | 'PLATFORM' | 'SYSTEM' | 'ANONYMOUS';

export interface RequestContextData {
  requestId: string;
  traceId?: string;
  spanId?: string;
  actorDomain: ActorDomain;
  tenantId?: number;
  userId?: number;
  username?: string;
  application: string;
  environment: string;
  version: string;
  instanceId: string;
}

export interface BoundedJsonResult {
  text?: string;
  value?: unknown;
  truncated: boolean;
  originalBytes: number;
}
