import { platformApi } from './request.ts'

export type PlatformActorDomain = 'PLATFORM' | 'SYSTEM' | 'ANONYMOUS'
export type JsonPrimitive = string | number | boolean | null
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue }
export type PlatformOperationAction = 'CREATE' | 'UPDATE' | 'DELETE' | 'LOGIN' | 'LOGOUT' | 'OTHER'
export type PlatformLoginType = 'LOGIN' | 'LOGOUT' | 'REFRESH' | 'REGISTER' | 'LOCK' | 'UNLOCK' | 'RISK_REJECTED'
export type PlatformErrorSource = 'backend' | 'frontend'
export type PlatformLogProcessStatus = 'OPEN' | 'PROCESSING' | 'RESOLVED' | 'IGNORED'
export type PlatformAlertLifecycle = 'FIRING' | 'RESOLVED' | 'ACKNOWLEDGED'
export type PlatformExportStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED'
export type PlatformExportLogType = 'operation' | 'login-security' | 'backend-error' | 'frontend-error' | 'alert'

export interface PlatformPageResult<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
}

export interface PlatformPagedLogQuery {
  page?: number
  pageSize?: number
  startTime?: string
  endTime?: string
}

export interface PlatformCorrelatedLog {
  requestId: string | null
  traceId: string | null
}

export interface PlatformOperationLog extends PlatformCorrelatedLog {
  id: number
  eventId: string
  platformUserId: number | null
  username: string | null
  actorDomain: 'PLATFORM'
  action: PlatformOperationAction
  semanticAction: string | null
  source: string | null
  module: string | null
  targetId: string | null
  targetType: string | null
  description: string | null
  beforeValue: JsonValue | null
  afterValue: JsonValue | null
  diff: JsonValue | null
  truncated: boolean
  originalBytes: number | null
  ip: string | null
  userAgent: string | null
  method: string | null
  path: string | null
  statusCode: number | null
  duration: number | null
  success: boolean
  error: string | null
  createdAt: string
}

export interface PlatformLoginLog extends PlatformCorrelatedLog {
  id: number
  eventId: string
  platformUserId: number | null
  username: string | null
  actorDomain: 'PLATFORM'
  type: PlatformLoginType
  ip: string | null
  userAgent: string | null
  success: boolean
  reasonCode: string | null
  message: string | null
  createdAt: string
}

interface PlatformErrorBase extends PlatformCorrelatedLog {
  id: number
  actorDomain: PlatformActorDomain
  userId: number | null
  username: string | null
  fingerprint: string
  message: string
  route: string | null
  firstOccurredAt: string
  lastOccurredAt: string
  occurrenceCount: number
  processStatus: PlatformLogProcessStatus
  processedByUserId: number | null
  processNote: string | null
  processedAt: string | null
  truncated: boolean
  originalBytes: number | null
  createdAt: string
  updatedAt: string
}

export interface PlatformBackendErrorLog extends PlatformErrorBase {
  source: 'backend'
  exceptionClass: string
  exceptionStack: string | null
  method: string | null
  statusCode: number | null
}

export interface PlatformFrontendErrorLog extends PlatformErrorBase {
  source: 'frontend'
  stack: string | null
  buildVersion: string
  browser: string | null
}

export type PlatformErrorLog = PlatformBackendErrorLog | PlatformFrontendErrorLog

export interface PlatformAlertLog {
  id: number
  eventId: string
  actorDomain: PlatformActorDomain
  fingerprint: string
  ruleName: string
  severity: string | null
  labels: JsonValue | null
  annotations: JsonValue | null
  lifecycle: PlatformAlertLifecycle
  startsAt: string
  resolvedAt: string | null
  acknowledgedAt: string | null
  acknowledgedByUserId: number | null
  acknowledgeNote: string | null
  notificationStatus: string | null
  repeatCount: number
  createdAt: string
  updatedAt: string
}

export interface PlatformLogArchive {
  id: number
  archiveId: string
  actorDomain: 'PLATFORM'
  logType: string
  rangeStart: string
  rangeEnd: string
  recordCount: number
  sha256: string
  status: string
  formatVersion: number
  verifiedAt: string | null
  error: string | null
  createdByUserId: number | null
  createdAt: string
  updatedAt: string
}

export interface PlatformOperationLogQuery extends PlatformPagedLogQuery {
  userId?: number
  module?: string
  method?: string
  path?: string
  statusCode?: number
  action?: PlatformOperationAction
  success?: boolean
  requestId?: string
  traceId?: string
}

export interface PlatformLoginLogQuery extends PlatformPagedLogQuery {
  userId?: number
  type?: PlatformLoginType
  success?: boolean
  reasonCode?: string
  requestId?: string
  traceId?: string
}

export interface PlatformErrorLogQuery extends PlatformPagedLogQuery {
  processStatus?: PlatformLogProcessStatus
  fingerprint?: string
  requestId?: string
  traceId?: string
}

export interface PlatformAlertLogQuery extends PlatformPagedLogQuery {
  lifecycle?: PlatformAlertLifecycle
  fingerprint?: string
  severity?: string
}

export interface RequestPlatformLogExportInput {
  logType: PlatformExportLogType
  startTime: string
  endTime: string
}

export interface PlatformLogExportRequestResult {
  jobId: string
  status: 'PENDING'
}

export interface PlatformLogExportStatus {
  jobId: string
  status: PlatformExportStatus
  recordCount: number
  expiresAt: string
  error: string | null
}

export interface PlatformSafeDownload {
  url: string
  expiresIn: number
}

export interface PlatformArchiveStageResult {
  archiveId: string
  stagedCount: number
}

export interface PlatformArchiveMergeResult {
  archiveId: string
  mergedCount: number
}

export const getPlatformOperations = (params: PlatformOperationLogQuery) =>
  platformApi.get<PlatformPageResult<PlatformOperationLog>>('/platform/logs/operations', { params })

export const getPlatformOperation = (id: number) =>
  platformApi.get<PlatformOperationLog>(`/platform/logs/operations/${id}`)

export const getPlatformLogins = (params: PlatformLoginLogQuery) =>
  platformApi.get<PlatformPageResult<PlatformLoginLog>>('/platform/logs/logins', { params })

export const getPlatformLogin = (id: number) =>
  platformApi.get<PlatformLoginLog>(`/platform/logs/logins/${id}`)

export const getPlatformErrors = (params: PlatformErrorLogQuery) =>
  platformApi.get<PlatformPageResult<PlatformErrorLog>>('/platform/logs/errors', { params })

export function getPlatformError(source: 'backend', id: number): Promise<PlatformBackendErrorLog>
export function getPlatformError(source: 'frontend', id: number): Promise<PlatformFrontendErrorLog>
export function getPlatformError(source: PlatformErrorSource, id: number): Promise<PlatformErrorLog>
export function getPlatformError(source: PlatformErrorSource, id: number): Promise<PlatformErrorLog> {
  return platformApi.get<PlatformErrorLog>(`/platform/logs/errors/${source}/${id}`)
}

export const getPlatformAlerts = (params: PlatformAlertLogQuery) =>
  platformApi.get<PlatformPageResult<PlatformAlertLog>>('/platform/logs/alerts', { params })

export const getPlatformAlert = (id: number) =>
  platformApi.get<PlatformAlertLog>(`/platform/logs/alerts/${id}`)

export const getPlatformArchives = (params: PlatformPagedLogQuery) =>
  platformApi.get<PlatformPageResult<PlatformLogArchive>>('/platform/logs/archives', { params })

export const getPlatformArchive = (id: number) =>
  platformApi.get<PlatformLogArchive>(`/platform/logs/archives/${id}`)

export const getPlatformArchiveDownload = (archiveId: string) =>
  platformApi.get<PlatformSafeDownload>(`/platform/logs/archives/${encodeURIComponent(archiveId)}/download`)

export const stagePlatformArchiveRestore = (archiveId: string) =>
  platformApi.post<PlatformArchiveStageResult>(`/platform/logs/archives/${encodeURIComponent(archiveId)}/restore/stage`)

export const mergePlatformArchiveRestore = (archiveId: string, reason: string) =>
  platformApi.post<PlatformArchiveMergeResult>(`/platform/logs/archives/${encodeURIComponent(archiveId)}/restore/merge`, { reason })

export const requestPlatformLogExport = (data: RequestPlatformLogExportInput) =>
  platformApi.post<PlatformLogExportRequestResult>('/platform/logs/exports', data)

export const getPlatformExportStatus = (jobId: string) =>
  platformApi.get<PlatformLogExportStatus>(`/platform/logs/exports/${encodeURIComponent(jobId)}`)

export const getPlatformExportDownload = (jobId: string) =>
  platformApi.get<PlatformSafeDownload>(`/platform/logs/exports/${encodeURIComponent(jobId)}/download`)
