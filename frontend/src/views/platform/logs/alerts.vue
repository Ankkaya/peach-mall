<template>
  <PageContainer>
    <PlatformLogNav />
    <n-alert type="info" :show-icon="true" class="mb-4">平台告警为只读视图；确认与处置由具备对应后端能力的租户流程或运维系统执行。</n-alert>
    <n-alert v-if="table.error.value" type="error" class="mb-4">{{ errorMessage(table.error.value, '获取平台告警失败') }}</n-alert>
    <BaseTable :result="table" :query-fields="queryFields" export-permission="platform:log:export" :permission-checker="platformAuthStore.hasPermission" @export="exportVisible = true" />
    <LogDetailDrawer v-model:show="detailVisible" title="平台告警详情" :loading="detailLoading" :error="detailError" :sections="detailSections" />
    <PlatformAsyncLogExportModal v-model:show="exportVisible" :log-types="exportTypes" :time-range="table.query.value.timeRange" />
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, h, ref } from 'vue'
import { NButton, NTag, useMessage, type DataTableColumns } from 'naive-ui'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { getPlatformAlert, getPlatformAlerts, type PlatformAlertLifecycle, type PlatformAlertLog } from '@/api/platform-logs'
import { useTable } from '@/composables/table/useTable'
import { usePlatformAuthStore } from '@/store'
import type { TableQueryField } from '@/types/table'
import { createActionColumn, createIndexColumn } from '@/utils/table'
import LogDetailDrawer, { type LogDetailSection } from '@/views/system/logs/components/LogDetailDrawer.vue'
import { createInitialTimeRange, errorMessage, formatLogDateTime, serializeLogFilters, timeRangeField, type LogTimeQuery } from '@/views/system/logs/log-page-utils'
import PlatformAsyncLogExportModal, { type PlatformLogExportOption } from './components/PlatformAsyncLogExportModal.vue'
import PlatformLogNav from './components/PlatformLogNav.vue'

interface AlertQuery extends LogTimeQuery {
  lifecycle?: PlatformAlertLifecycle
  fingerprint: string
  severity: string
}

const platformAuthStore = usePlatformAuthStore()
const message = useMessage()
const exportVisible = ref(false)
const exportTypes: readonly PlatformLogExportOption[] = [{ label: '平台告警记录', value: 'alert' }]
const detailVisible = ref(false)
const detailLoading = ref(false)
const detailError = ref<string | null>(null)
const detail = ref<PlatformAlertLog | null>(null)
const queryFields: TableQueryField<AlertQuery>[] = [
  timeRangeField<AlertQuery>(),
  { key: 'lifecycle', label: '生命周期', type: 'select', options: ['FIRING', 'RESOLVED', 'ACKNOWLEDGED'].map(value => ({ label: value, value })) },
  { key: 'severity', label: '严重级别' },
  { key: 'fingerprint', label: '指纹' },
]
let table!: ReturnType<typeof useTable<PlatformAlertLog, AlertQuery>>
const columns: DataTableColumns<PlatformAlertLog> = [
  createIndexColumn(() => (table.pagination.page - 1) * table.pagination.pageSize),
  { title: '规则', key: 'ruleName', minWidth: 190, ellipsis: { tooltip: true } },
  { title: '级别', key: 'severity', width: 100, render: row => row.severity || '-' },
  { title: '状态', key: 'lifecycle', width: 130, render: row => h(NTag, { size: 'small', type: row.lifecycle === 'FIRING' ? 'error' : row.lifecycle === 'RESOLVED' ? 'success' : 'warning' }, { default: () => row.lifecycle }) },
  { title: '指纹', key: 'fingerprint', width: 180, ellipsis: { tooltip: true } },
  { title: '重复次数', key: 'repeatCount', width: 100 },
  { title: '通知状态', key: 'notificationStatus', width: 120, render: row => row.notificationStatus || '-' },
  { title: '开始时间', key: 'startsAt', width: 180, render: row => formatLogDateTime(row.startsAt) },
  createActionColumn({ title: '操作', key: 'actions', render: row => h(NButton, { text: true, type: 'primary', onClick: () => void openDetail(row.id) }, { default: () => '详情' }) }, 1),
]
table = useTable({
  key: 'platform-log-alerts',
  initialQuery: { timeRange: createInitialTimeRange(), fingerprint: '', severity: '' },
  columns,
  rowKey: 'id',
  pageSizes: [10, 20, 50, 100],
  serializeQuery: serializeLogFilters,
  fetch: getPlatformAlerts,
  onError: error => message.error(errorMessage(error, '获取平台告警失败')),
})
const detailSections = computed<LogDetailSection[]>(() => detail.value ? [
  { title: '告警摘要', content: { eventId: detail.value.eventId, actorDomain: detail.value.actorDomain, ruleName: detail.value.ruleName, fingerprint: detail.value.fingerprint, severity: detail.value.severity, lifecycle: detail.value.lifecycle, startsAt: detail.value.startsAt, resolvedAt: detail.value.resolvedAt, repeatCount: detail.value.repeatCount } },
  { title: '标签（已脱敏）', content: detail.value.labels },
  { title: '注解（已脱敏）', content: detail.value.annotations },
  { title: '确认与通知', content: { acknowledgedAt: detail.value.acknowledgedAt, acknowledgedByUserId: detail.value.acknowledgedByUserId, acknowledgeNote: detail.value.acknowledgeNote, notificationStatus: detail.value.notificationStatus } },
] : [])

async function openDetail(id: number) {
  detailVisible.value = true
  detailLoading.value = true
  detailError.value = null
  detail.value = null
  try { detail.value = await getPlatformAlert(id) }
  catch (error) { detailError.value = errorMessage(error, '获取详情失败') }
  finally { detailLoading.value = false }
}
</script>
