import type { ComputedRef, Ref, WritableComputedRef } from 'vue'
import type { DataTableColumns, DataTableRowKey } from 'naive-ui'

export type DataTableMode = 'paged' | 'list' | 'tree'

export interface PageResult<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
}

export interface DataTablePagination {
  page: number
  pageSize: number
  total: number
  pageSizes: number[]
  showSizePicker: boolean
}

export type QueryFieldType = 'input' | 'select' | 'number' | 'date' | 'date-range' | 'date-time-range'

export interface TableQueryField<Q extends Record<string, unknown>> {
  key: Extract<keyof Q, string>
  label: string
  type?: QueryFieldType
  placeholder?: string
  clearable?: boolean
  options?: Array<{
    label: string
    value: string | number | boolean
    disabled?: boolean
  }>
  disabled?: boolean
  advanced?: boolean
}

export interface TableHookResult<T, Q extends Record<string, unknown>> {
  mode: DataTableMode
  query: Ref<Q>
  data: Ref<T[]>
  loading: Ref<boolean>
  error: Ref<unknown>
  columns: ComputedRef<DataTableColumns<T>>
  columnOptions: ComputedRef<Array<{ key: string; title: string; disabled: boolean; defaultHidden: boolean }>>
  checkedColumnKeys: WritableComputedRef<string[]>
  tableScrollX: ComputedRef<number>
  selectedRowKeys: Ref<DataTableRowKey[]>
  pagination: DataTablePagination
  rowKey: (row: T) => DataTableRowKey
  getData: () => Promise<void>
  getDataByPage: (page?: number) => Promise<void>
  resetSearch: () => Promise<void>
  setPage: (page: number) => Promise<void>
  setPageSize: (pageSize: number) => Promise<void>
  setQueryValue: <K extends keyof Q>(key: K, value: Q[K]) => void
  setSelectedRowKeys: (keys: DataTableRowKey[]) => void
  setCheckedColumnKeys: (keys: string[]) => void
  resetColumnSettings: () => void
  reloadAfterDelete: (deletedCount?: number) => Promise<void>
}

/** Flat component-facing table state. Composables return TableHookResult refs instead. */
export interface DataTableController<T, Q extends Record<string, unknown>> {
  mode: DataTableMode
  query: Q
  data: T[]
  loading: boolean
  error: unknown
  columns: DataTableColumns<T>
  columnOptions: Array<{ key: string; title: string; disabled: boolean; defaultHidden: boolean }>
  checkedColumnKeys: string[]
  tableScrollX: number
  selectedRowKeys: DataTableRowKey[]
  pagination: DataTablePagination
  rowKey: (row: T) => DataTableRowKey
  search: () => Promise<void>
  reset: () => Promise<void>
  refresh: () => Promise<void>
  setPage: (page: number) => Promise<void>
  setPageSize: (pageSize: number) => Promise<void>
  setQueryValue: <K extends keyof Q>(key: K, value: Q[K]) => void
  setSelectedRowKeys: (keys: DataTableRowKey[]) => void
  setCheckedColumnKeys: (keys: string[]) => void
  resetColumnSettings: () => void
  reloadAfterDelete: (deletedCount?: number) => Promise<void>
}

export interface CrudResource<T, Query, Create, Update, Key = number> {
  list: (query: Query) => Promise<PageResult<T> | T[]>
  create?: (data: Create) => Promise<T>
  update?: (id: Key, data: Update) => Promise<T>
  remove?: (id: Key) => Promise<unknown>
  removeMany?: (ids: Key[]) => Promise<unknown>
}
