<template>
  <n-card class="base-table-main bg-container transition-theme" :bordered="false">
    <slot name="toolbar" />

    <NDataTable
      v-bind="dataTableProps"
      :columns="columns"
      :data="table.data"
      :loading="table.loading"
      :scroll-x="scrollX"
      :row-key="table.rowKey"
      :checked-row-keys="table.selectedRowKeys"
      :expanded-row-keys="expandedRowKeys"
      :pagination="false"
      striped
      @update:checked-row-keys="table.setSelectedRowKeys"
      @update:expanded-row-keys="handleExpandedRowKeysUpdate"
    />

    <div v-if="$slots.footer" class="base-table-main__footer">
      <slot name="footer" />
    </div>
  </n-card>
</template>

<script setup lang="ts" generic="T extends object, Q extends Record<string, unknown>">
import { computed, ref, watch } from 'vue'
import { NDataTable, type DataTableColumns, type DataTableRowKey } from 'naive-ui'
import type { DataTableController } from '@/types/table'
import { getTableScrollX, normalizeTableHeaderAlign } from '@/utils/table'

defineOptions({
  name: 'BaseTableMain',
})

const props = withDefaults(defineProps<{
  table: DataTableController<T, Q>
  dataTableProps?: Record<string, unknown>
}>(), {
  dataTableProps: () => ({}),
})

const columns = computed<DataTableColumns<T>>(() => normalizeTableHeaderAlign(props.table.columns))
const scrollX = computed(() => props.table.tableScrollX || getTableScrollX(columns.value))
const managedExpandedRowKeys = ref<DataTableRowKey[]>()
const expandedRowKeys = computed<DataTableRowKey[] | undefined>(() => {
  const controlledKeys = props.dataTableProps.expandedRowKeys
  return Array.isArray(controlledKeys)
    ? controlledKeys as DataTableRowKey[]
    : managedExpandedRowKeys.value
})

function collectExpandableRowKeys(rows: T[]): DataTableRowKey[] {
  const keys: DataTableRowKey[] = []

  for (const row of rows) {
    const children = (row as T & { children?: T[] }).children
    if (children?.length) {
      keys.push(props.table.rowKey(row), ...collectExpandableRowKeys(children))
    }
  }

  return keys
}

function callExpandedRowKeysHandler(name: string, keys: DataTableRowKey[]) {
  const handler = props.dataTableProps[name]
  if (typeof handler === 'function') {
    handler(keys)
  }
}

function handleExpandedRowKeysUpdate(keys: DataTableRowKey[]) {
  managedExpandedRowKeys.value = keys
  callExpandedRowKeysHandler('onUpdate:expandedRowKeys', keys)
  callExpandedRowKeysHandler('onUpdateExpandedRowKeys', keys)
}

watch(
  [() => props.table.data, () => props.table.mode, () => props.dataTableProps.defaultExpandAll],
  ([data, mode, defaultExpandAll]) => {
    if (mode === 'tree' && defaultExpandAll === true && !Array.isArray(props.dataTableProps.expandedRowKeys)) {
      managedExpandedRowKeys.value = collectExpandableRowKeys(data as T[])
    }
  },
  { immediate: true },
)
</script>

<style scoped lang="scss">
.base-table-main {
  @apply min-w-0;

  &__footer {
    @apply mt-4;
  }
}
</style>
