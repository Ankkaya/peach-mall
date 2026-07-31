<template>
  <PageContainer>
    <PlatformLogNav />
    <n-alert type="info" :show-icon="true" class="mb-4">
      平台异常为后端与前端来源的合并只读视图；所有行与详情字段均由后端统一脱敏。导出时必须明确选择来源。
    </n-alert>
    <n-alert v-if="table.error.value" type="error" class="mb-4">{{ errorMessage(table.error.value, '获取平台异常失败') }}</n-alert>
    <BaseTable
      :result="table"
      :query-fields="queryFields"
      export-permission="platform:log:export"
      :permission-checker="platformAuthStore.hasPermission"
      @export="exportVisible = true"
    />
    <LogDetailDrawer v-model:show="detailVisible" title="平台异常详情" :loading="detailLoading" :error="detailError" :sections="detailSections">
      <CorrelationLinks v-if="detail" :request-id="detail.requestId" :trace-id="detail.traceId" :start-time="detailRange.startTime" :end-time="detailRange.endTime" />
    </LogDetailDrawer>
    <PlatformAsyncLogExportModal v-model:show="exportVisible" :log-types="exportTypes" :time-range="table.query.value.timeRange" />
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, h, ref } from 'vue'
import { NButton, NTag, useMessage, type DataTableColumns } from 'naive-ui'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import {
  getPlatformError,
  getPlatformErrors,
  type PlatformErrorLog,
  type PlatformLogProcessStatus,
} from '@/api/platform-logs'
import { useTable } from '@/composables/table/useTable'
import { usePlatformAuthStore } from '@/store'
import type { TableQueryField } from '@/types/table'
import { createActionColumn, createIndexColumn } from '@/utils/table'
import { pickerRangeToUtc } from '@/utils/log-query'
import CorrelationLinks from '@/views/system/logs/components/CorrelationLinks.vue'
import LogDetailDrawer, { type LogDetailSection } from '@/views/system/logs/components/LogDetailDrawer.vue'
import { createInitialTimeRange, errorMessage, formatLogDateTime, serializeLogFilters, timeRangeField, type LogTimeQuery } from '@/views/system/logs/log-page-utils'
import PlatformAsyncLogExportModal, { type PlatformLogExportOption } from './components/PlatformAsyncLogExportModal.vue'
import PlatformLogNav from './components/PlatformLogNav.vue'

interface ErrorQuery extends LogTimeQuery {
  processStatus?: PlatformLogProcessStatus
  fingerprint: string
  requestId: string
  traceId: string
}

const platformAuthStore = usePlatformAuthStore()
const message = useMessage()
const exportVisible = ref(false)
const exportTypes: readonly PlatformLogExportOption[] = [
  { label: '后端异常', value: 'backend-error' },
  { label: '前端异常', value: 'frontend-error' },
]
const detailVisible = ref(false)
const detailLoading = ref(false)
const detailError = ref<string | null>(null)
const detail = ref<PlatformErrorLog | null>(null)
const queryFields: TableQueryField<ErrorQuery>[] = [
  timeRangeField<ErrorQuery>(),
  { key: 'processStatus', label: '处理状态', type: 'select', options: ['OPEN', 'PROCESSING', 'RESOLVED', 'IGNORED'].map(value => ({ label: value, value })) },
  { key: 'fingerprint', label: '指纹' },
  { key: 'requestId', label: 'requestId' },
  { key: 'traceId', label: 'traceId' },
]
let table!: ReturnType<typeof useTable<PlatformErrorLog, ErrorQuery>>
const columns: DataTableColumns<PlatformErrorLog> = [
  createIndexColumn(() => (table.pagination.page - 1) * table.pagination.pageSize),
  { title: '来源', key: 'source', width: 90, render: row => h(NTag, { size: 'small', type: row.source === 'backend' ? 'warning' : 'info' }, { default: () => row.source === 'backend' ? '后端' : '前端' }) },
  { title: '指纹', key: 'fingerprint', width: 170, ellipsis: { tooltip: true } },
  { title: '消息（已脱敏）', key: 'message', minWidth: 240, ellipsis: { tooltip: true } },
  { title: '分类', key: 'classification', width: 160, ellipsis: { tooltip: true }, render: row => row.source === 'backend' ? row.exceptionClass : row.buildVersion },
  { title: '路由', key: 'route', width: 200, ellipsis: { tooltip: true }, render: row => row.route || '-' },
  { title: '次数', key: 'occurrenceCount', width: 80 },
  { title: '状态', key: 'processStatus', width: 110, render: row => h(NTag, { size: 'small', type: row.processStatus === 'OPEN' ? 'error' : row.processStatus === 'RESOLVED' ? 'success' : 'warning' }, { default: () => row.processStatus }) },
  { title: 'requestId', key: 'requestId', width: 180, ellipsis: { tooltip: true }, render: row => row.requestId || '-' },
  { title: '最近发生', key: 'lastOccurredAt', width: 180, render: row => formatLogDateTime(row.lastOccurredAt) },
  createActionColumn({ title: '操作', key: 'actions', render: row => h(NButton, { text: true, type: 'primary', onClick: () => void openDetail(row) }, { default: () => '详情' }) }, 1),
]
table = useTable({
  key: 'platform-log-errors',
  initialQuery: { timeRange: createInitialTimeRange(), fingerprint: '', requestId: '', traceId: '' },
  columns,
  rowKey: 'id',
  pageSizes: [10, 20, 50, 100],
  serializeQuery: serializeLogFilters,
  fetch: getPlatformErrors,
  onError: error => message.error(errorMessage(error, '获取平台异常失败')),
})
const detailRange = computed(() => pickerRangeToUtc(table.query.value.timeRange))
const detailSections = computed<LogDetailSection[]>(() => {
  const row = detail.value
  if (!row) return []
  const base: LogDetailSection[] = [
    { title: '异常摘要（已脱敏）', content: { source: row.source, actorDomain: row.actorDomain, fingerprint: row.fingerprint, message: row.message, route: row.route, occurrenceCount: row.occurrenceCount, firstOccurredAt: row.firstOccurredAt, lastOccurredAt: row.lastOccurredAt } },
    { title: '处理状态', content: { processStatus: row.processStatus, processNote: row.processNote, processedByUserId: row.processedByUserId, processedAt: row.processedAt } },
  ]
  return row.source === 'backend'
    ? [...base, { title: '后端堆栈（后端已脱敏）', content: row.exceptionStack }, { title: '后端分类', content: { exceptionClass: row.exceptionClass, method: row.method, statusCode: row.statusCode } }]
    : [...base, { title: '前端堆栈（后端已脱敏）', content: row.stack }, { title: '客户端', content: { buildVersion: row.buildVersion, browser: row.browser } }]
})

async function openDetail(row: PlatformErrorLog) {
  detailVisible.value = true
  detailLoading.value = true
  detailError.value = null
  detail.value = null
  try { detail.value = await getPlatformError(row.source, row.id) }
  catch (error) { detailError.value = errorMessage(error, '获取详情失败') }
  finally { detailLoading.value = false }
}
</script>
