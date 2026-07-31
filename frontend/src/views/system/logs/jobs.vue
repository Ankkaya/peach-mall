<template>
  <PageContainer>
    <SystemLogNav />
    <n-alert v-if="table.error.value" type="error" class="mb-4">{{ errorMessage(table.error.value, '获取任务日志失败') }}</n-alert>
    <BaseTable :result="table" :query-fields="queryFields" export-permission="system:log-export" @export="exportVisible = true" />
    <LogDetailDrawer v-model:show="detailVisible" title="任务执行详情" :loading="detailLoading" :error="detailError" :sections="detailSections">
      <CorrelationLinks v-if="detail" :request-id="detail.requestId" :trace-id="detail.traceId" :start-time="detailRange.startTime" :end-time="detailRange.endTime" />
    </LogDetailDrawer>
    <AsyncLogExportModal v-model:show="exportVisible" log-type="job" :time-range="table.query.value.timeRange" />
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, h, ref } from 'vue'
import { NButton, NTag, useMessage, type DataTableColumns } from 'naive-ui'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { getJobLog, getJobLogs, type JobLog, type JobStatus, type JobTrigger } from '@/api/system-logs'
import { useTable } from '@/composables/table/useTable'
import type { TableQueryField } from '@/types/table'
import { createActionColumn, createIndexColumn } from '@/utils/table'
import { pickerRangeToUtc } from '@/utils/log-query'
import AsyncLogExportModal from './components/AsyncLogExportModal.vue'
import CorrelationLinks from './components/CorrelationLinks.vue'
import LogDetailDrawer, { type LogDetailSection } from './components/LogDetailDrawer.vue'
import SystemLogNav from './components/SystemLogNav.vue'
import { createInitialTimeRange, errorMessage, formatLogDateTime, serializeLogFilters, timeRangeField, type LogTimeQuery } from './log-page-utils'

interface JobQuery extends LogTimeQuery { jobName: string; status?: JobStatus; trigger?: JobTrigger }
const message = useMessage()
const exportVisible = ref(false)
const detailVisible = ref(false)
const detailLoading = ref(false)
const detailError = ref<string | null>(null)
const detail = ref<JobLog | null>(null)
const queryFields: TableQueryField<JobQuery>[] = [
  timeRangeField<JobQuery>(), { key: 'jobName', label: '任务名称' },
  { key: 'status', label: '状态', type: 'select', options: ['RUNNING', 'SUCCEEDED', 'FAILED'].map(value => ({ label: value, value })) },
  { key: 'trigger', label: '触发方式', type: 'select', options: ['SCHEDULED', 'MANUAL', 'RETRY'].map(value => ({ label: value, value })) },
]
let table!: ReturnType<typeof useTable<JobLog, JobQuery>>
const columns: DataTableColumns<JobLog> = [
  createIndexColumn(() => (table.pagination.page - 1) * table.pagination.pageSize),
  { title: '任务', key: 'jobName', minWidth: 180, ellipsis: { tooltip: true } },
  { title: '触发', key: 'trigger', width: 110 },
  { title: '状态', key: 'status', width: 110, render: row => h(NTag, { size: 'small', type: row.status === 'FAILED' ? 'error' : row.status === 'SUCCEEDED' ? 'success' : 'warning' }, { default: () => row.status }) },
  { title: '尝试次数', key: 'attempt', width: 100 },
  { title: '耗时(ms)', key: 'duration', width: 110, render: row => row.duration ?? '-' },
  { title: '错误', key: 'error', minWidth: 200, ellipsis: { tooltip: true }, render: row => row.error || '-' },
  { title: 'requestId', key: 'requestId', width: 180, ellipsis: { tooltip: true }, render: row => row.requestId || '-' },
  { title: '开始时间', key: 'startedAt', width: 180, render: row => formatLogDateTime(row.startedAt) },
  createActionColumn({ title: '操作', key: 'actions', render: row => h(NButton, { text: true, type: 'primary', onClick: () => void openDetail(row.id) }, { default: () => '详情' }) }, 1),
]
table = useTable({
  key: 'system-log-jobs', initialQuery: { timeRange: createInitialTimeRange(), jobName: '' }, columns, rowKey: 'id',
  pageSizes: [10, 20, 50, 100], serializeQuery: serializeLogFilters, fetch: getJobLogs,
  onError: error => message.error(errorMessage(error, '获取任务日志失败')),
})
const detailRange = computed(() => pickerRangeToUtc(table.query.value.timeRange))
const detailSections = computed<LogDetailSection[]>(() => detail.value ? [
  { title: '执行信息', content: { eventId: detail.value.eventId, jobName: detail.value.jobName, trigger: detail.value.trigger, status: detail.value.status, attempt: detail.value.attempt, startedAt: detail.value.startedAt, finishedAt: detail.value.finishedAt, duration: detail.value.duration } },
  { title: '结果摘要（已脱敏）', content: detail.value.result },
  ...(detail.value.error ? [{ title: '错误摘要（已脱敏）', content: detail.value.error }] : []),
] : [])
async function openDetail(id: number) {
  detailVisible.value = true; detailLoading.value = true; detailError.value = null; detail.value = null
  try { detail.value = await getJobLog(id) } catch (error) { detailError.value = errorMessage(error, '获取详情失败') } finally { detailLoading.value = false }
}
</script>

