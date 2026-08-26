<template>
  <div class="base-table">
    <TableSearch v-if="queryFields.length > 0" :table="tableAdapter" :query-fields="queryFields">
      <template
        v-for="field in customQueryFields"
        :key="field.key"
        #[`query-${field.key}`]="slotProps"
      >
        <slot :name="`query-${field.key}`" v-bind="slotProps" />
      </template>
    </TableSearch>

    <TableMain :table="tableAdapter" :data-table-props="dataTableProps">
      <template #toolbar>
        <TableToolbar
          :table="tableAdapter"
          :show-create="showCreate"
          :create-label="createLabel"
          :create-disabled="createDisabled"
          :create-permission="createPermission"
          :export-permission="exportPermission"
          :batch-delete-permission="batchDeletePermission"
          :permission-checker="permissionChecker"
          :export-loading="exportLoading"
          :batch-delete-loading="batchDeleteLoading"
          refreshable
          @export="emit('export')"
          @batch-delete="emit('batch-delete')"
          @create="emit('create')"
        >
          <template v-if="$slots['toolbar-prefix']" #prefix><slot name="toolbar-prefix" /></template>
          <template v-if="$slots['toolbar-suffix']" #suffix><slot name="toolbar-suffix" /></template>
        </TableToolbar>
      </template>

      <template v-if="tableAdapter.mode === 'paged'" #footer>
        <TablePagination
          :page="tableAdapter.pagination.page"
          :page-size="tableAdapter.pagination.pageSize"
          :page-sizes="tableAdapter.pagination.pageSizes"
          :item-count="tableAdapter.pagination.total"
          :show-size-picker="tableAdapter.pagination.showSizePicker"
          @update:page="tableAdapter.setPage"
          @update:pageSize="tableAdapter.setPageSize"
        />
      </template>
    </TableMain>
  </div>
</template>

<script setup lang="ts" generic="T extends object, Q extends Record<string, unknown>">
import { computed, useSlots } from 'vue'
import type { DataTableColumns, DataTableRowKey } from 'naive-ui'
import TableMain from './main.vue'
import TableSearch from './search.vue'
import TableToolbar from './toolbar.vue'
import TablePagination from './pagination.vue'
import type { DataTableController, DataTableMode, DataTablePagination, TableHookResult, TableQueryField } from '@/types/table'

defineOptions({
  name: 'BaseTable',
})

const props = withDefaults(defineProps<{
  result?: TableHookResult<T, Q>
  mode?: DataTableMode
  query?: Q
  data?: T[]
  loading?: boolean
  error?: unknown
  columns?: DataTableColumns<T>
  columnOptions?: Array<{ key: string; title: string; disabled: boolean; defaultHidden: boolean }>
  checkedColumnKeys?: string[]
  tableScrollX?: number
  selectedRowKeys?: DataTableRowKey[]
  pagination?: DataTablePagination
  rowKey?: (row: T) => DataTableRowKey
  getData?: () => Promise<void>
  getDataByPage?: (page?: number) => Promise<void>
  resetSearch?: () => Promise<void>
  setPage?: (page: number) => Promise<void>
  setPageSize?: (pageSize: number) => Promise<void>
  setQueryValue?: <K extends keyof Q>(key: K, value: Q[K]) => void
  setSelectedRowKeys?: (keys: DataTableRowKey[]) => void
  setCheckedColumnKeys?: (keys: string[]) => void
  resetColumnSettings?: () => void
  reloadAfterDelete?: (deletedCount?: number) => Promise<void>
  queryFields?: TableQueryField<Q>[]
  showCreate?: boolean
  createLabel?: string
  createDisabled?: boolean
  createPermission?: string | string[]
  exportPermission?: string | string[]
  batchDeletePermission?: string | string[]
  permissionChecker?: (permission?: string | string[]) => boolean
  exportLoading?: boolean
  batchDeleteLoading?: boolean
  dataTableProps?: Record<string, unknown>
}>(), {
  queryFields: () => [],
  showCreate: false,
  createLabel: '新增',
  createDisabled: false,
  createPermission: undefined,
  exportPermission: undefined,
  batchDeletePermission: undefined,
  permissionChecker: undefined,
  exportLoading: false,
  batchDeleteLoading: false,
  dataTableProps: () => ({}),
})

const emit = defineEmits<{
  create: []
  export: []
  'batch-delete': []
}>()

const slots = useSlots()
const noopAsync = async () => {}
const noop = () => {}
const tableAdapter = computed<DataTableController<T, Q>>(() => {
  const result = props.result
  return {
    mode: result?.mode ?? props.mode ?? 'list',
    query: result?.query.value ?? props.query ?? ({} as Q),
    data: result?.data.value ?? props.data ?? [],
    loading: result?.loading.value ?? props.loading ?? false,
    error: result?.error.value ?? props.error ?? null,
    columns: result?.columns.value ?? props.columns ?? [],
    columnOptions: result?.columnOptions.value ?? props.columnOptions ?? [],
    checkedColumnKeys: result?.checkedColumnKeys.value ?? props.checkedColumnKeys ?? [],
    tableScrollX: result?.tableScrollX.value ?? props.tableScrollX ?? 0,
    selectedRowKeys: result?.selectedRowKeys.value ?? props.selectedRowKeys ?? [],
    pagination: result?.pagination ?? props.pagination ?? {
      page: 1, pageSize: 10, total: 0, pageSizes: [10, 20, 50, 100], showSizePicker: true,
    },
    rowKey: result?.rowKey ?? props.rowKey ?? (() => ''),
    search: () => (result?.getDataByPage ?? props.getDataByPage ?? noopAsync)(),
    reset: result?.resetSearch ?? props.resetSearch ?? noopAsync,
    refresh: result?.getData ?? props.getData ?? noopAsync,
    setPage: result?.setPage ?? props.setPage ?? noopAsync,
    setPageSize: result?.setPageSize ?? props.setPageSize ?? noopAsync,
    setQueryValue: result?.setQueryValue ?? props.setQueryValue ?? noop,
    setSelectedRowKeys: result?.setSelectedRowKeys ?? props.setSelectedRowKeys ?? noop,
    setCheckedColumnKeys: result?.setCheckedColumnKeys ?? props.setCheckedColumnKeys ?? noop,
    resetColumnSettings: result?.resetColumnSettings ?? props.resetColumnSettings ?? noop,
    reloadAfterDelete: result?.reloadAfterDelete ?? props.reloadAfterDelete ?? noopAsync,
  }
})
const customQueryFields = computed(() => props.queryFields.filter(field => (
  Boolean(slots[`query-${field.key}`])
)))
</script>
