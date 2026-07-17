<template>
  <div
    v-if="hasContent"
    class="base-table-toolbar"
    :class="{ 'base-table-toolbar--split': hasPrimaryActions }"
  >
    <div v-if="hasPrimaryActions" class="base-table-toolbar__main">
      <n-space align="center" wrap>
        <slot name="prefix" />
        <n-button v-if="canCreate" type="primary" :disabled="createDisabled" @click="emit('create')">
          {{ createLabel }}
        </n-button>
        <slot name="suffix" />
      </n-space>
    </div>

    <div v-if="hasExtraActions" class="base-table-toolbar__extra">
      <n-space align="center" :size="8">
        <n-button v-if="refreshable" secondary :loading="table.loading" @click="table.refresh">
          <template #icon>
            <n-icon><refresh-outline /></n-icon>
          </template>
          刷新
        </n-button>
        <n-button v-if="canExport" secondary :loading="exportLoading" @click="emit('export')">
          <template #icon>
            <n-icon><download-outline /></n-icon>
          </template>
          导出
        </n-button>
        <n-button
          v-if="canBatchDelete"
          secondary
          type="error"
          :disabled="table.selectedRowKeys.length <= 0"
          :loading="batchDeleteLoading"
          @click="emit('batch-delete')"
        >
          <template #icon>
            <n-icon><trash-outline /></n-icon>
          </template>
          批量删除
        </n-button>
      </n-space>

      <TableColumnSettings
        v-if="hasColumnSettings"
        :value="table.checkedColumnKeys"
        :options="table.columnOptions"
        @update:value="handleColumnSettingUpdate"
        @reset="table.resetColumnSettings"
      />
    </div>
  </div>
</template>

<script setup lang="ts" generic="T extends object, Q extends Record<string, unknown>">
import { computed, useSlots } from 'vue'
import { NIcon } from 'naive-ui'
import { DownloadOutline, RefreshOutline, TrashOutline } from '@vicons/ionicons5'
import TableColumnSettings from './column-settings.vue'
import { useAuthStore } from '@/store'
import type { DataTableController } from '@/types/table'

defineOptions({
  name: 'BaseTableToolbar',
})

const props = withDefaults(defineProps<{
  table: DataTableController<T, Q>
  showCreate?: boolean
  createLabel?: string
  createDisabled?: boolean
  createPermission?: string | string[]
  exportPermission?: string | string[]
  batchDeletePermission?: string | string[]
  permissionChecker?: (permission?: string | string[]) => boolean
  exportLoading?: boolean
  batchDeleteLoading?: boolean
  refreshable?: boolean
}>(), {
  showCreate: false,
  createLabel: '新增',
  createDisabled: false,
  createPermission: undefined,
  exportPermission: undefined,
  batchDeletePermission: undefined,
  permissionChecker: undefined,
  exportLoading: false,
  batchDeleteLoading: false,
  refreshable: false,
})

const emit = defineEmits<{
  export: []
  'batch-delete': []
  create: []
}>()

const slots = useSlots()
const authStore = useAuthStore()
const hasColumnSettings = computed(() => props.table.columnOptions.length > 0)
const hasPermission = (permission?: string | string[]) => props.permissionChecker
  ? props.permissionChecker(permission)
  : authStore.hasPermission(permission)
const canExport = computed(() => Boolean(props.exportPermission) && hasPermission(props.exportPermission))
const canCreate = computed(() => props.showCreate && (
  !props.createPermission || hasPermission(props.createPermission)
))
const canBatchDelete = computed(() => (
  Boolean(props.batchDeletePermission) && hasPermission(props.batchDeletePermission)
))
const hasExtraActions = computed(() => (
  props.refreshable || canExport.value || canBatchDelete.value || hasColumnSettings.value
))
const hasPrimaryActions = computed(() => (
  canCreate.value || Boolean(slots.prefix) || Boolean(slots.suffix)
))
const hasContent = computed(() => hasPrimaryActions.value || hasExtraActions.value)

function handleColumnSettingUpdate(value: string[]) {
  props.table.setCheckedColumnKeys(value)
}
</script>

<style scoped lang="scss">
.base-table-toolbar {
  @apply mb-4 flex justify-end;

  &--split {
    @apply items-center justify-between gap-4;
  }

  &__main {
    @apply min-w-0 flex-1;
  }

  &__extra {
    @apply flex shrink-0 items-center gap-2;
  }
}
</style>
