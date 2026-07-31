import request from './request'

export type JsonPrimitive = string | number | boolean | null
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue }
export type ActorDomain = 'TENANT' | 'PLATFORM' | 'SYSTEM' | 'ANONYMOUS'
export type LogAction = 'CREATE' | 'UPDATE' | 'DELETE' | 'LOGIN' | 'LOGOUT' | 'EXPORT' | 'IMPORT' | 'OTHER'
export type LoginLogType = 'LOGIN' | 'LOGOUT' | 'REFRESH' | 'REGISTER' | 'LOCK' | 'UNLOCK' | 'RISK_REJECTED'
export type ErrorSource = 'backend' | 'frontend'
export type LogProcessStatus = 'OPEN' | 'PROCESSING' | 'RESOLVED' | 'IGNORED'
export type JobStatus = 'RUNNING' | 'SUCCEEDED' | 'FAILED'
export type JobTrigger = 'SCHEDULED' | 'MANUAL' | 'RETRY'
export type AlertLifecycle = 'FIRING' | 'RESOLVED' | 'ACKNOWLEDGED'
export type ArchiveStatus = 'RUNNING' | 'VERIFIED' | 'FAILED' | 'DELETED'
export type ExportStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED'
export type ExportLogType = 'operation' | 'login-security' | 'access' | 'backend-error' | 'frontend-error' | 'job' | 'alert'

export interface PageResult<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
}

export interface PagedLogQuery {
  page?: number
  pageSize?: number
  startTime?: string
  endTime?: string
}

export interface CorrelatedLog {
  requestId: string | null
  traceId: string | null
  grafana?: {
    requestId?: string
    traceId?: string
  }
}

export interface OperationLog extends CorrelatedLog {
  id: number
  eventId: string
  actorDomain: ActorDomain
  tenantId: number
  userId: number | null
  username: string | null
  action: LogAction
  semanticAction: string | null
  source: string | null
  success: boolean
  module: string | null
  target: string | null
  targetId: string | null
  targetType: string | null
  description: string | null
  method: string | null
  path: string | null
  ip: string | null
  userAgent: string | null
  statusCode: number | null
  duration: number | null
  beforeValue: JsonValue | null
  afterValue: JsonValue | null
  diff: JsonValue | null
  truncated: boolean
  originalBytes: number | null
  error: string | null
  createdAt: string
}

export interface LoginLog extends CorrelatedLog {
  id: number
  eventId: string
  actorDomain: ActorDomain
  tenantId: number
  userId: number | null
  username: string | null
  type: LoginLogType
  ip: string | null
  userAgent: string | null
  success: boolean
  message: string | null
  reasonCode: string | null
  createdAt: string
}

export interface AccessLog extends CorrelatedLog {
  id: number
  actorDomain: ActorDomain
  tenantId: number | null
  userId: number | null
  username: string | null
  route: string
  method: string
  statusCode: number
  duration: number
  ip: string | null
  userAgent: string | null
  startedAt: string
  endedAt: string
  slow: boolean
  createdAt: string
}

interface ErrorLogBase extends CorrelatedLog {
  id: number
  actorDomain: ActorDomain
  tenantId: number | null
  userId: number | null
  username: string | null
  fingerprint: string
  message: string
  route: string | null
  firstOccurredAt: string
  lastOccurredAt: string
  occurrenceCount: number
  processStatus: LogProcessStatus
  processedByUserId: number | null
  processNote: string | null
  processedAt: string | null
  truncated: boolean
  originalBytes: number | null
  createdAt: string
  updatedAt: string
}

export interface BackendErrorLog extends ErrorLogBase {
  source: 'backend'
  exceptionClass: string
  exceptionStack: string | null
  method: string | null
  statusCode: number | null
}

export interface FrontendErrorLog extends ErrorLogBase {
  source: 'frontend'
  stack: string | null
  buildVersion: string
  browser: string | null
}

export type ErrorLog = BackendErrorLog | FrontendErrorLog

export interface JobLog extends CorrelatedLog {
  id: number
  eventId: string
  actorDomain: ActorDomain
  tenantId: number | null
  actorId: number | null
  username: string | null
  jobName: string
  trigger: JobTrigger
  status: JobStatus
  attempt: number
  startedAt: string
  finishedAt: string | null
  duration: number | null
  result: JsonValue | null
  error: string | null
  truncated: boolean
  originalBytes: number | null
  createdAt: string
  updatedAt: string
}

export interface AlertLog {
  id: number
  eventId: string
  actorDomain: ActorDomain
  tenantId: number | null
  fingerprint: string
  ruleName: string
  severity: string | null
  labels: JsonValue | null
  annotations: JsonValue | null
  lifecycle: AlertLifecycle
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

export interface LogArchive {
  id: number
  archiveId: string
  actorDomain: ActorDomain
  tenantId: number | null
  logType: string
  rangeStart: string
  rangeEnd: string
  recordCount: number
  sha256: string
  status: ArchiveStatus | string
  formatVersion: number
  verifiedAt: string | null
  error: string | null
  createdByUserId: number | null
  createdAt: string
  updatedAt: string
}

export interface OperationLogQuery extends PagedLogQuery {
  userId?: number
  module?: string
  method?: string
  path?: string
  statusCode?: number
  action?: LogAction
  requestId?: string
  traceId?: string
}

export interface LoginLogQuery extends PagedLogQuery {
  userId?: number
  type?: LoginLogType
  success?: boolean
  requestId?: string
  traceId?: string
}

export interface AccessLogQuery extends PagedLogQuery {
  route?: string
  method?: string
  statusCode?: number
  slow?: boolean
  requestId?: string
  traceId?: string
}

export interface ErrorLogQuery extends PagedLogQuery {
  processStatus?: LogProcessStatus
  fingerprint?: string
  requestId?: string
  traceId?: string
}

export interface JobLogQuery extends PagedLogQuery {
  jobName?: string
  status?: JobStatus
  trigger?: JobTrigger
}

export interface AlertLogQuery extends PagedLogQuery {
  lifecycle?: AlertLifecycle
  fingerprint?: string
  severity?: string
}

export interface UpdateErrorStatusInput {
  processStatus: LogProcessStatus
  processNote?: string
}

export interface AcknowledgeAlertInput {
  note?: string
}

export interface RequestLogExportInput {
  logType: ExportLogType
  startTime: string
  endTime: string
}

export interface LogExportRequestResult {
  jobId: string
  status: 'PENDING'
}

export interface LogExportStatus {
  jobId: string
  status: ExportStatus
  recordCount: number
  expiresAt: string
  error: string | null
}

export interface SafeDownload {
  url: string
  expiresIn: number
}

export interface ArchiveStageResult {
  archiveId: string
  stagedCount: number
}

export interface ArchiveMergeResult {
  archiveId: string
  mergedCount: number
}

export const getOperationLogs = (params: OperationLogQuery) =>
  request.get<PageResult<OperationLog>>('/system-logs/operations', { params })

export const getOperationLog = (id: number) =>
  request.get<OperationLog>(`/system-logs/operations/${id}`)

export const getLoginLogs = (params: LoginLogQuery) =>
  request.get<PageResult<LoginLog>>('/system-logs/logins', { params })

export const getLoginLog = (id: number) =>
  request.get<LoginLog>(`/system-logs/logins/${id}`)

export const getAccessLogs = (params: AccessLogQuery) =>
  request.get<PageResult<AccessLog>>('/system-logs/access', { params })

export const getAccessLog = (id: number, createdAt: string) =>
  request.get<AccessLog>(`/system-logs/access/${id}`, { params: { createdAt } })

export const getBackendErrorLogs = async (params: ErrorLogQuery): Promise<PageResult<BackendErrorLog>> => {
  const result = await request.get<PageResult<Omit<BackendErrorLog, 'source'>>>('/system-logs/errors/backend', { params })
  return { ...result, list: result.list.map(row => ({ ...row, source: 'backend' })) }
}

export const getFrontendErrorLogs = async (params: ErrorLogQuery): Promise<PageResult<FrontendErrorLog>> => {
  const result = await request.get<PageResult<Omit<FrontendErrorLog, 'source'>>>('/system-logs/errors/frontend', { params })
  return { ...result, list: result.list.map(row => ({ ...row, source: 'frontend' })) }
}

export const getErrorLog = <S extends ErrorSource>(source: S, id: number) =>
  request.get<S extends 'backend' ? BackendErrorLog : FrontendErrorLog>(`/system-logs/errors/${source}/${id}`)

export const updateErrorStatus = <S extends ErrorSource>(source: S, id: number, data: UpdateErrorStatusInput) =>
  request.patch<S extends 'backend' ? BackendErrorLog : FrontendErrorLog>(`/system-logs/errors/${source}/${id}/status`, data)

export const getJobLogs = (params: JobLogQuery) =>
  request.get<PageResult<JobLog>>('/system-logs/jobs', { params })

export const getJobLog = (id: number) =>
  request.get<JobLog>(`/system-logs/jobs/${id}`)

export const getAlerts = (params: AlertLogQuery) =>
  request.get<PageResult<AlertLog>>('/system-logs/alerts', { params })

export const getAlert = (id: number) =>
  request.get<AlertLog>(`/system-logs/alerts/${id}`)

export const acknowledgeAlert = (id: number, data: AcknowledgeAlertInput) =>
  request.patch<AlertLog>(`/system-logs/alerts/${id}/acknowledge`, data)

export const getArchives = (params: PagedLogQuery) =>
  request.get<PageResult<LogArchive>>('/system-logs/archives', { params })

export const getArchive = (id: number) =>
  request.get<LogArchive>(`/system-logs/archives/${id}`)

export const getArchiveDownload = (archiveId: string) =>
  request.get<SafeDownload>(`/system-logs/archives/${encodeURIComponent(archiveId)}/download`)

export const stageArchiveRestore = (archiveId: string) =>
  request.post<ArchiveStageResult>(`/system-logs/archives/${encodeURIComponent(archiveId)}/restore/stage`)

export const mergeArchiveRestore = (archiveId: string, reason: string) =>
  request.post<ArchiveMergeResult>(`/system-logs/archives/${encodeURIComponent(archiveId)}/restore/merge`, { reason })

export const requestLogExport = (data: RequestLogExportInput) =>
  request.post<LogExportRequestResult>('/system-logs/exports', data)

export const getLogExportStatus = (jobId: string) =>
  request.get<LogExportStatus>(`/system-logs/exports/${encodeURIComponent(jobId)}`)

export const getLogExportDownload = (jobId: string) =>
  request.get<SafeDownload>(`/system-logs/exports/${encodeURIComponent(jobId)}/download`)
