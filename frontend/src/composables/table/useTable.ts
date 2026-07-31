import { onMounted, reactive, ref, toRaw } from 'vue'
import type { MaybeRefOrGetter, Ref } from 'vue'
import type { DataTableColumns, DataTableRowKey } from 'naive-ui'
import { useColumnSettings } from './useColumnSettings'
import type { DataTableMode, PageResult, TableHookResult } from '@/types/table'

export type TableQuery<Q extends Record<string, unknown>> = Q & {
  page?: number
  pageSize?: number
}

export interface UseTableOptions<T, Q extends Record<string, unknown>> {
  key: string
  mode?: DataTableMode
  initialQuery: Q
  fetch: (query: TableQuery<Q>) => Promise<PageResult<T> | T[]>
  columns: MaybeRefOrGetter<DataTableColumns<T>>
  rowKey: Extract<keyof T, string> | ((row: T) => DataTableRowKey)
  pageSize?: number
  pageSizes?: number[]
  showSizePicker?: boolean
  immediate?: boolean
  serializeQuery?: (query: Q) => Record<string, unknown>
  onError?: (error: unknown) => void
}

function cloneValue<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value)
  return JSON.parse(JSON.stringify(value)) as T
}

function compactQuery<Q extends Record<string, unknown>>(query: Q) {
  return Object.entries(query).reduce<Record<string, unknown>>((result, [key, value]) => {
    if (value !== '' && value !== null && value !== undefined) result[key] = value
    return result
  }, {})
}

function isPageResult<T>(value: PageResult<T> | T[]): value is PageResult<T> {
  return !Array.isArray(value) && Array.isArray(value.list)
}

/**
 * Manages table querying and presentation state only.
 * Business mutations belong to the page or a feature-specific composable.
 */
export function useTable<T, Q extends Record<string, unknown>>(
  options: UseTableOptions<T, Q>,
): TableHookResult<T, Q> {
  const mode = options.mode ?? 'paged'
  const initialQuery = cloneValue(options.initialQuery)
  const query = ref(cloneValue(initialQuery)) as Ref<Q>
  const data = ref<T[]>([]) as Ref<T[]>
  const loading = ref(false)
  const error = ref<unknown>(null)
  const selectedRowKeys = ref<DataTableRowKey[]>([])
  const pagination = reactive({
    page: 1,
    pageSize: options.pageSize ?? 10,
    total: 0,
    pageSizes: options.pageSizes ?? [10, 20, 50, 100],
    showSizePicker: options.showSizePicker ?? true,
  })
  const columnSettings = useColumnSettings<T>(options.key, options.columns)

  const rowKey = typeof options.rowKey === 'function'
    ? options.rowKey
    : (row: T) => {
        const value = row[options.rowKey as keyof T]
        if (typeof value !== 'string' && typeof value !== 'number') {
          throw new Error(`Table row key "${String(options.rowKey)}" must be a string or number`)
        }
        return value
      }

  let latestRequest = 0

  async function getData() {
    const requestId = ++latestRequest
    loading.value = true
    error.value = null

    try {
      const rawQuery = cloneValue(toRaw(query.value))
      const serialized = options.serializeQuery ? options.serializeQuery(rawQuery) : compactQuery(rawQuery)
      const requestQuery = {
        ...serialized,
        ...(mode === 'paged' ? { page: pagination.page, pageSize: pagination.pageSize } : {}),
      } as TableQuery<Q>
      const response = await options.fetch(requestQuery)
      if (requestId !== latestRequest) return

      if (isPageResult(response)) {
        data.value = response.list
        pagination.total = response.total
        pagination.page = response.page
        pagination.pageSize = response.pageSize
      } else {
        data.value = response
        pagination.total = response.length
      }
      selectedRowKeys.value = []
    } catch (caught) {
      if (requestId !== latestRequest) return
      error.value = caught
      options.onError?.(caught)
    } finally {
      if (requestId === latestRequest) loading.value = false
    }
  }

  async function getDataByPage(page = 1) {
    pagination.page = Math.max(1, page)
    await getData()
  }

  async function resetSearch() {
    query.value = cloneValue(initialQuery)
    await getDataByPage()
  }

  async function setPage(page: number) {
    pagination.page = Math.max(1, page)
    await getData()
  }

  async function setPageSize(pageSize: number) {
    pagination.pageSize = pageSize
    pagination.page = 1
    await getData()
  }

  function setQueryValue<K extends keyof Q>(key: K, value: Q[K]) {
    query.value[key] = value
  }

  function setSelectedRowKeys(keys: DataTableRowKey[]) {
    selectedRowKeys.value = keys
  }

  function setCheckedColumnKeys(keys: string[]) {
    columnSettings.checkedColumnKeys.value = keys
  }

  async function reloadAfterDelete(deletedCount = 1) {
    if (mode === 'paged' && data.value.length <= deletedCount && pagination.page > 1) {
      pagination.page -= 1
    }
    await getData()
  }

  const result: TableHookResult<T, Q> = {
    mode,
    query,
    data,
    loading,
    error,
    columns: columnSettings.columns,
    columnOptions: columnSettings.columnOptions,
    checkedColumnKeys: columnSettings.checkedColumnKeys,
    tableScrollX: columnSettings.tableScrollX,
    selectedRowKeys,
    pagination,
    rowKey,
    getData,
    getDataByPage,
    resetSearch,
    setPage,
    setPageSize,
    setQueryValue,
    setSelectedRowKeys,
    setCheckedColumnKeys,
    resetColumnSettings: columnSettings.resetColumnSettings,
    reloadAfterDelete,
  }

  if (options.immediate !== false) onMounted(getData)

  return result
}
