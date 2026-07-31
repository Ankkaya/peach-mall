<template>
  <PageContainer>
    <SystemLogNav />
    <n-alert v-if="table.error.value" type="error" class="mb-4">{{ errorMessage(table.error.value, '获取操作审计失败') }}</n-alert>
    <BaseTable
      :result="table"
      :query-fields="queryFields"
      export-permission="system:log-export"
      :export-loading="false"
      @export="exportVisible = true"
    />
    <LogDetailDrawer
      v-model:show="detailVisible"
      title="操作审计详情"
      :loading="detailLoading"
      :error="detailError"
      :sections="detailSections"
    >
      <CorrelationLinks
        v-if="detail"
        :request-id="detail.requestId"
        :trace-id="detail.traceId"
        :start-time="detailRange.startTime"
        :end-time="detailRange.endTime"
      />
      <JsonDiffViewer
        v-if="detail"
        class="mt-4"
        :before-value="detail.beforeValue"
        :after-value="detail.afterValue"
        :diff="detail.diff"
      />
    </LogDetailDrawer>
    <AsyncLogExportModal v-model:show="exportVisible" log-type="operation" :time-range="table.query.value.timeRange" />
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, h, ref } from 'vue'
import { NButton, NTag, useMessage, type DataTableColumns } from 'naive-ui'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { getOperationLog, getOperationLogs, type LogAction, type OperationLog } from '@/api/system-logs'
import { useTable } from '@/composables/table/useTable'
import type { TableQueryField } from '@/types/table'
import { createActionColumn, createIndexColumn } from '@/utils/table'
import { pickerRangeToUtc } from '@/utils/log-query'
import AsyncLogExportModal from './components/AsyncLogExportModal.vue'
import CorrelationLinks from './components/CorrelationLinks.vue'
import JsonDiffViewer from './components/JsonDiffViewer.vue'
import LogDetailDrawer, { type LogDetailSection } from './components/LogDetailDrawer.vue'
import SystemLogNav from './components/SystemLogNav.vue'
import { createInitialTimeRange, errorMessage, formatLogDateTime, serializeLogFilters, timeRangeField, type LogTimeQuery } from './log-page-utils'

interface OperationQuery extends LogTimeQuery {
  userId?: number
  module: string
  method?: string
  path: string
  statusCode?: number
  action?: LogAction
  requestId: string
  traceId: string
}

const message = useMessage()
const exportVisible = ref(false)
const detailVisible = ref(false)
const detailLoading = ref(false)
const detailError = ref<string | null>(null)
const detail = ref<OperationLog | null>(null)
const actionOptions = ['CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'LOGOUT', 'EXPORT', 'IMPORT', 'OTHER']
  .map(value => ({ label: value, value }))
const methodOptions = ['POST', 'PUT', 'PATCH', 'DELETE'].map(value => ({ label: value, value }))
const queryFields: TableQueryField<OperationQuery>[] = [
  timeRangeField<OperationQuery>(),
  { key: 'module', label: '模块' },
  { key: 'method', label: '方法', type: 'select', options: methodOptions },
  { key: 'path', label: '路径' },
  { key: 'action', label: '动作', type: 'select', options: actionOptions },
  { key: 'statusCode', label: '状态码', type: 'number' },
  { key: 'userId', label: '用户 ID', type: 'number' },
  { key: 'requestId', label: 'requestId' },
  { key: 'traceId', label: 'traceId' },
]

let table!: ReturnType<typeof useTable<OperationLog, OperationQuery>>
const columns: DataTableColumns<OperationLog> = [
  createIndexColumn(() => (table.pagination.page - 1) * table.pagination.pageSize),
  { title: '用户', key: 'username', width: 120, render: row => row.username || '-' },
  { title: '模块', key: 'module', width: 140, render: row => row.module || '-' },
  { title: '动作', key: 'action', width: 110, render: row => h(NTag, { size: 'small', type: row.success ? 'info' : 'error' }, { default: () => row.action }) },
  { title: '语义动作', key: 'semanticAction', width: 160, ellipsis: { tooltip: true }, render: row => row.semanticAction || '-' },
  { title: '目标', key: 'targetId', width: 150, ellipsis: { tooltip: true }, render: row => row.targetId || '-' },
  { title: '路径', key: 'path', width: 220, ellipsis: { tooltip: true }, render: row => row.path || '-' },
  { title: '状态码', key: 'statusCode', width: 90, render: row => row.statusCode ?? '-' },
  { title: 'requestId', key: 'requestId', width: 180, ellipsis: { tooltip: true }, render: row => row.requestId || '-' },
  { title: '时间', key: 'createdAt', width: 180, render: row => formatLogDateTime(row.createdAt) },
  createActionColumn({ title: '操作', key: 'actions', render: row => h(NButton, { text: true, type: 'primary', onClick: () => void openDetail(row.id) }, { default: () => '详情' }) }, 1),
]
table = useTable({
  key: 'system-log-operations',
  initialQuery: { timeRange: createInitialTimeRange(), module: '', path: '', requestId: '', traceId: '' },
  columns,
  rowKey: 'id',
  pageSizes: [10, 20, 50, 100],
  serializeQuery: serializeLogFilters,
  fetch: getOperationLogs,
  onError: error => message.error(errorMessage(error, '获取操作审计失败')),
})

const detailRange = computed(() => pickerRangeToUtc(table.query.value.timeRange))
const detailSections = computed<LogDetailSection[]>(() => detail.value ? [
  { title: '事件信息', content: {
    eventId: detail.value.eventId, action: detail.value.action, semanticAction: detail.value.semanticAction,
    module: detail.value.module, targetType: detail.value.targetType, targetId: detail.value.targetId,
    success: detail.value.success, description: detail.value.description, source: detail.value.source,
  } },
  { title: '请求元数据（已脱敏）', content: {
    method: detail.value.method, path: detail.value.path, statusCode: detail.value.statusCode,
    ip: detail.value.ip, userAgent: detail.value.userAgent, duration: detail.value.duration,
  } },
  ...(detail.value.error ? [{ title: '错误摘要（已脱敏）', content: detail.value.error }] : []),
] : [])

async function openDetail(id: number) {
  detailVisible.value = true
  detailLoading.value = true
  detailError.value = null
  detail.value = null
  try { detail.value = await getOperationLog(id) }
  catch (error) { detailError.value = errorMessage(error, '获取详情失败') }
  finally { detailLoading.value = false }
}
</script>
