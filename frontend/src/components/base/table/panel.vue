<template>
  <n-card class="base-table-panel bg-container transition-theme" :bordered="false">
    <div
      v-if="$slots.toolbar || hasBuiltInActions || hasColumnSettings"
      class="base-table-panel__toolbar"
      :class="{ 'base-table-panel__toolbar--split': Boolean($slots.toolbar) }"
    >
      <div v-if="$slots.toolbar" class="base-table-panel__toolbar-main"><slot name="toolbar" /></div>
      <div v-if="hasBuiltInActions || hasColumnSettings" class="base-table-panel__toolbar-extra">
        <n-space align="center" :size="8">
          <n-button v-if="refreshable" secondary :loading="refreshLoading" @click="emit('refresh')">
            <template #icon><n-icon><refresh-outline /></n-icon></template>
            刷新
          </n-button>
          <n-button v-if="canExport" secondary :loading="exportLoading" @click="emit('export')">
            <template #icon><n-icon><download-outline /></n-icon></template>
            导出
          </n-button>
          <n-button
            v-if="canBatchDelete"
            secondary
            type="error"
            :disabled="selectedCount <= 0"
            :loading="batchDeleteLoading"
            @click="emit('batch-delete')"
          >
            <template #icon><n-icon><trash-outline /></n-icon></template>
            批量删除
          </n-button>
        </n-space>
        <TableColumnSettings
          v-if="hasColumnSettings"
          :value="columnSettingValue"
          :options="columnSettingOptions"
          @update:value="emit('update:column-setting-value', $event)"
          @reset="emit('reset-columns')"
        />
      </div>
    </div>
    <slot />
    <div v-if="$slots.footer" class="base-table-panel__footer"><slot name="footer" /></div>
  </n-card>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { NButton, NIcon, NSpace } from 'naive-ui'
import { DownloadOutline, RefreshOutline, TrashOutline } from '@vicons/ionicons5'
import TableColumnSettings from './column-settings.vue'
import type { TableColumnSettingOption } from '@/utils/table-column-settings'
import { useAuthStore } from '@/store'

const props = withDefaults(defineProps<{
  columnSettingOptions?: TableColumnSettingOption[]
  columnSettingValue?: string[]
  exportPermission?: string | string[]
  batchDeletePermission?: string | string[]
  permissionChecker?: (permission?: string | string[]) => boolean
  exportLoading?: boolean
  batchDeleteLoading?: boolean
  refreshable?: boolean
  refreshLoading?: boolean
  selectedCount?: number
}>(), {
  columnSettingOptions: () => [], columnSettingValue: () => [], exportPermission: undefined,
  batchDeletePermission: undefined, permissionChecker: undefined, exportLoading: false,
  batchDeleteLoading: false, refreshable: false, refreshLoading: false, selectedCount: 0,
})

const emit = defineEmits<{
  'update:column-setting-value': [value: string[]]
  'reset-columns': []
  export: []
  'batch-delete': []
  refresh: []
}>()
const authStore = useAuthStore()
const hasColumnSettings = computed(() => props.columnSettingOptions.length > 0)
const hasPermission = (permission?: string | string[]) => props.permissionChecker
  ? props.permissionChecker(permission)
  : authStore.hasPermission(permission)
const canExport = computed(() => Boolean(props.exportPermission) && hasPermission(props.exportPermission))
const canBatchDelete = computed(() => Boolean(props.batchDeletePermission) && hasPermission(props.batchDeletePermission))
const hasBuiltInActions = computed(() => props.refreshable || canExport.value || canBatchDelete.value)
</script>

<style scoped lang="scss">
.base-table-panel {
  &__toolbar {
    @apply mb-4 flex justify-end;

    &--split {
      @apply items-center justify-between gap-4;
    }
  }

  &__toolbar-main {
    @apply min-w-0 flex-1;
  }

  &__toolbar-extra {
    @apply flex shrink-0 items-center gap-2;
  }

  &__footer {
    @apply mt-4;
  }
}
</style>
