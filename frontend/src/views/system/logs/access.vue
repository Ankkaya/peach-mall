<template>
  <PageContainer>
    <SystemLogNav />
    <n-alert v-if="table.error.value" type="error" class="mb-4">{{ errorMessage(table.error.value, '获取访问日志失败') }}</n-alert>
    <BaseTable :result="table" :query-fields="queryFields" export-permission="system:log-export" @export="exportVisible = true" />
    <LogDetailDrawer v-model:show="detailVisible" title="API 访问详情" :loading="detailLoading" :error="detailError" :sections="detailSections">
      <CorrelationLinks v-if="detail" :request-id="detail.requestId" :trace-id="detail.traceId" :start-time="detailRange.startTime" :end-time="detailRange.endTime" />
    </LogDetailDrawer>
    <AsyncLogExportModal v-model:show="exportVisible" log-type="access" :time-range="table.query.value.timeRange" />
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, h, ref } from 'vue'
import { NButton, NTag, useMessage, type DataTableColumns } from 'naive-ui'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { getAccessLog, getAccessLogs, type AccessLog } from '@/api/system-logs'
import { useTable } from '@/composables/table/useTable'
import type { TableQueryField } from '@/types/table'
import { createActionColumn, createIndexColumn } from '@/utils/table'
import { pickerRangeToUtc } from '@/utils/log-query'
import AsyncLogExportModal from './components/AsyncLogExportModal.vue'
import CorrelationLinks from './components/CorrelationLinks.vue'
import LogDetailDrawer, { type LogDetailSection } from './components/LogDetailDrawer.vue'
import SystemLogNav from './components/SystemLogNav.vue'
import { createInitialTimeRange, errorMessage, formatLogDateTime, serializeLogFilters, timeRangeField, type LogTimeQuery } from './log-page-utils'

interface AccessQuery extends LogTimeQuery { route: string; method?: string; statusCode?: number; slow?: boolean; requestId: string; traceId: string }
const message = useMessage()
const exportVisible = ref(false)
const detailVisible = ref(false)
const detailLoading = ref(false)
const detailError = ref<string | null>(null)
const detail = ref<AccessLog | null>(null)
const queryFields: TableQueryField<AccessQuery>[] = [
  timeRangeField<AccessQuery>(), { key: 'route', label: '路由' },
  { key: 'method', label: '方法', type: 'select', options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map(value => ({ label: value, value })) },
  { key: 'statusCode', label: '状态码', type: 'number' },
  { key: 'slow', label: '慢请求', type: 'select', options: [{ label: '是', value: true }, { label: '否', value: false }] },
  { key: 'requestId', label: 'requestId' }, { key: 'traceId', label: 'traceId' },
]
let table!: ReturnType<typeof useTable<AccessLog, AccessQuery>>
const columns: DataTableColumns<AccessLog> = [
  createIndexColumn(() => (table.pagination.page - 1) * table.pagination.pageSize),
  { title: '方法', key: 'method', width: 90 },
  { title: '路由', key: 'route', minWidth: 220, ellipsis: { tooltip: true } },
  { title: '状态', key: 'statusCode', width: 90, render: row => h(NTag, { size: 'small', type: row.statusCode >= 500 ? 'error' : row.statusCode >= 400 ? 'warning' : 'success' }, { default: () => String(row.statusCode) }) },
  { title: '耗时(ms)', key: 'duration', width: 110 },
  { title: '慢请求', key: 'slow', width: 90, render: row => row.slow ? h(NTag, { type: 'warning', size: 'small' }, { default: () => '是' }) : '否' },
  { title: '用户', key: 'username', width: 120, render: row => row.username || '-' },
  { title: 'requestId', key: 'requestId', width: 190, ellipsis: { tooltip: true } },
  { title: '时间', key: 'createdAt', width: 180, render: row => formatLogDateTime(row.createdAt) },
  createActionColumn({ title: '操作', key: 'actions', render: row => h(NButton, { text: true, type: 'primary', onClick: () => void openDetail(row) }, { default: () => '详情' }) }, 1),
]
table = useTable({
  key: 'system-log-access', initialQuery: { timeRange: createInitialTimeRange(), route: '', requestId: '', traceId: '' },
  columns, rowKey: row => `${row.id}:${row.createdAt}`, pageSizes: [10, 20, 50, 100], serializeQuery: serializeLogFilters,
  fetch: getAccessLogs, onError: error => message.error(errorMessage(error, '获取访问日志失败')),
})
const detailRange = computed(() => pickerRangeToUtc(table.query.value.timeRange))
const detailSections = computed<LogDetailSection[]>(() => detail.value ? [
  { title: '访问摘要', content: { route: detail.value.route, method: detail.value.method, statusCode: detail.value.statusCode, duration: detail.value.duration, slow: detail.value.slow } },
  { title: '请求上下文（已脱敏）', content: { userId: detail.value.userId, username: detail.value.username, ip: detail.value.ip, userAgent: detail.value.userAgent, startedAt: detail.value.startedAt, endedAt: detail.value.endedAt } },
] : [])
async function openDetail(row: AccessLog) {
  detailVisible.value = true; detailLoading.value = true; detailError.value = null; detail.value = null
  try { detail.value = await getAccessLog(row.id, row.createdAt) } catch (error) { detailError.value = errorMessage(error, '获取详情失败') } finally { detailLoading.value = false }
}
</script>

