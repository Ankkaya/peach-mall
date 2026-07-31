<template>
  <PageContainer>
    <SystemLogNav />
    <n-alert v-if="table.error.value" type="error" class="mb-4">{{ errorMessage(table.error.value, '获取登录日志失败') }}</n-alert>
    <BaseTable
      :result="table"
      :query-fields="queryFields"
      export-permission="system:log-export"
      @export="exportVisible = true"
    />
    <LogDetailDrawer v-model:show="detailVisible" title="登录安全详情" :loading="detailLoading" :error="detailError" :sections="detailSections">
      <CorrelationLinks v-if="detail" :request-id="detail.requestId" :trace-id="detail.traceId" :start-time="detailRange.startTime" :end-time="detailRange.endTime" />
    </LogDetailDrawer>
    <AsyncLogExportModal v-model:show="exportVisible" log-type="login-security" :time-range="table.query.value.timeRange" />
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, h, ref } from 'vue'
import { NButton, NTag, useMessage, type DataTableColumns } from 'naive-ui'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { getLoginLog, getLoginLogs, type LoginLog, type LoginLogType } from '@/api/system-logs'
import { useTable } from '@/composables/table/useTable'
import type { TableQueryField } from '@/types/table'
import { createActionColumn, createIndexColumn } from '@/utils/table'
import { pickerRangeToUtc } from '@/utils/log-query'
import AsyncLogExportModal from './components/AsyncLogExportModal.vue'
import CorrelationLinks from './components/CorrelationLinks.vue'
import LogDetailDrawer, { type LogDetailSection } from './components/LogDetailDrawer.vue'
import SystemLogNav from './components/SystemLogNav.vue'
import { createInitialTimeRange, errorMessage, formatLogDateTime, serializeLogFilters, timeRangeField, type LogTimeQuery } from './log-page-utils'

interface LoginQuery extends LogTimeQuery {
  userId?: number
  type?: LoginLogType
  success?: boolean
  requestId: string
  traceId: string
}
const message = useMessage()
const exportVisible = ref(false)
const detailVisible = ref(false)
const detailLoading = ref(false)
const detailError = ref<string | null>(null)
const detail = ref<LoginLog | null>(null)
const queryFields: TableQueryField<LoginQuery>[] = [
  timeRangeField<LoginQuery>(),
  { key: 'type', label: '类型', type: 'select', options: ['LOGIN', 'LOGOUT', 'REFRESH', 'REGISTER', 'LOCK', 'UNLOCK', 'RISK_REJECTED'].map(value => ({ label: value, value })) },
  { key: 'success', label: '结果', type: 'select', options: [{ label: '成功', value: true }, { label: '失败', value: false }] },
  { key: 'userId', label: '用户 ID', type: 'number' },
  { key: 'requestId', label: 'requestId' },
  { key: 'traceId', label: 'traceId' },
]
let table!: ReturnType<typeof useTable<LoginLog, LoginQuery>>
const columns: DataTableColumns<LoginLog> = [
  createIndexColumn(() => (table.pagination.page - 1) * table.pagination.pageSize),
  { title: '用户', key: 'username', width: 120, render: row => row.username || '-' },
  { title: '类型', key: 'type', width: 130 },
  { title: '结果', key: 'success', width: 90, render: row => h(NTag, { size: 'small', type: row.success ? 'success' : 'error' }, { default: () => row.success ? '成功' : '失败' }) },
  { title: '原因码', key: 'reasonCode', width: 140, render: row => row.reasonCode || '-' },
  { title: 'IP', key: 'ip', width: 150, render: row => row.ip || '-' },
  { title: '消息', key: 'message', minWidth: 180, ellipsis: { tooltip: true }, render: row => row.message || '-' },
  { title: 'requestId', key: 'requestId', width: 180, ellipsis: { tooltip: true }, render: row => row.requestId || '-' },
  { title: '时间', key: 'createdAt', width: 180, render: row => formatLogDateTime(row.createdAt) },
  createActionColumn({ title: '操作', key: 'actions', render: row => h(NButton, { text: true, type: 'primary', onClick: () => void openDetail(row.id) }, { default: () => '详情' }) }, 1),
]
table = useTable({
  key: 'system-log-logins', initialQuery: { timeRange: createInitialTimeRange(), requestId: '', traceId: '' },
  columns, rowKey: 'id', pageSizes: [10, 20, 50, 100], serializeQuery: serializeLogFilters,
  fetch: getLoginLogs, onError: error => message.error(errorMessage(error, '获取登录日志失败')),
})
const detailRange = computed(() => pickerRangeToUtc(table.query.value.timeRange))
const detailSections = computed<LogDetailSection[]>(() => detail.value ? [
  { title: '安全事件', content: { eventId: detail.value.eventId, type: detail.value.type, success: detail.value.success, reasonCode: detail.value.reasonCode, message: detail.value.message } },
  { title: '客户端信息（已脱敏）', content: { ip: detail.value.ip, userAgent: detail.value.userAgent, userId: detail.value.userId, username: detail.value.username } },
] : [])
async function openDetail(id: number) {
  detailVisible.value = true; detailLoading.value = true; detailError.value = null; detail.value = null
  try { detail.value = await getLoginLog(id) } catch (error) { detailError.value = errorMessage(error, '获取详情失败') } finally { detailLoading.value = false }
}
</script>
