export const LOG_QUERY_DAY_MS = 24 * 60 * 60 * 1000
export const LOG_QUERY_MAX_RANGE_MS = 31 * LOG_QUERY_DAY_MS
export const LOG_QUERY_MAX_PAGE_SIZE = 100

export interface LogTimeRange {
  startTime: string
  endTime: string
}

export type LogTimeRangeValidation =
  | { valid: true }
  | { valid: false; message: string }

type LogQueryValue = string | number | boolean | null | undefined

export type LogQueryInput = Record<string, LogQueryValue> & {
  page?: number
  pageSize?: number
  startTime?: string
  endTime?: string
}

export type BuiltLogQuery = Record<string, string | number | boolean> & LogTimeRange & {
  page: number
  pageSize: number
}

function finiteTimestamp(value: string): number | null {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? timestamp : null
}

function normalizePositiveInteger(value: number | undefined, fallback: number, maximum?: number): number {
  if (!Number.isFinite(value)) return fallback
  const integer = Math.max(1, Math.trunc(value as number))
  return maximum ? Math.min(integer, maximum) : integer
}

export function createDefaultLogTimeRange(now: number | Date = Date.now()): LogTimeRange {
  const end = now instanceof Date ? now.getTime() : now
  if (!Number.isFinite(end)) throw new Error('当前时间无效')
  return {
    startTime: new Date(end - LOG_QUERY_DAY_MS).toISOString(),
    endTime: new Date(end).toISOString(),
  }
}

/** Date-time picker values are local UI instants; API boundaries are always UTC ISO strings. */
export function pickerRangeToUtc(value: [number, number]): LogTimeRange {
  const [start, end] = value
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('时间范围无效')
  return { startTime: new Date(start).toISOString(), endTime: new Date(end).toISOString() }
}

export function validateLogTimeRange(startTime: string, endTime: string): LogTimeRangeValidation {
  const start = finiteTimestamp(startTime)
  const end = finiteTimestamp(endTime)
  if (start === null || end === null) return { valid: false, message: '请选择有效的开始和结束时间' }
  if (start > end) return { valid: false, message: '开始时间不能晚于结束时间' }
  if (end - start > LOG_QUERY_MAX_RANGE_MS) return { valid: false, message: '单次查询时间跨度不能超过 31 天' }
  return { valid: true }
}

export function buildLogQuery(input: LogQueryInput, now: number | Date = Date.now()): BuiltLogQuery {
  const fallback = createDefaultLogTimeRange(now)
  const startTime = typeof input.startTime === 'string' && input.startTime.trim()
    ? input.startTime.trim()
    : fallback.startTime
  const endTime = typeof input.endTime === 'string' && input.endTime.trim()
    ? input.endTime.trim()
    : fallback.endTime
  const validation = validateLogTimeRange(startTime, endTime)
  if (!validation.valid) throw new Error(validation.message)

  const result: BuiltLogQuery = {
    page: normalizePositiveInteger(input.page, 1),
    pageSize: normalizePositiveInteger(input.pageSize, 20, LOG_QUERY_MAX_PAGE_SIZE),
    startTime,
    endTime,
  }

  for (const [key, rawValue] of Object.entries(input)) {
    if (['page', 'pageSize', 'startTime', 'endTime'].includes(key)) continue
    const value = typeof rawValue === 'string' ? rawValue.trim() : rawValue
    if (value !== '' && value !== null && value !== undefined) result[key] = value
  }
  return result
}

