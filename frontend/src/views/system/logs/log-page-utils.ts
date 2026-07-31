import type { TableQueryField } from '@/types/table'
import { buildLogQuery, createDefaultLogTimeRange, pickerRangeToUtc } from '@/utils/log-query'

export interface LogTimeQuery extends Record<string, unknown> {
  timeRange: [number, number]
}

export function createInitialTimeRange(): [number, number] {
  const range = createDefaultLogTimeRange()
  return [Date.parse(range.startTime), Date.parse(range.endTime)]
}

export function timeRangeField<Q extends LogTimeQuery>(): TableQueryField<Q> {
  return {
    key: 'timeRange' as Extract<keyof Q, string>,
    label: '时间范围',
    type: 'date-time-range',
    clearable: false,
  }
}

export function serializeLogFilters<Q extends LogTimeQuery>(query: Q): Record<string, string | number | boolean> {
  const { timeRange, ...filters } = query
  const range = pickerRangeToUtc(timeRange)
  return buildLogQuery({ ...filters, ...range } as Parameters<typeof buildLogQuery>[0])
}

export function formatLogDateTime(value?: string | null): string {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-'
}

export function errorMessage(error: unknown, fallback: string): string {
  return (error as { message?: string })?.message || fallback
}
