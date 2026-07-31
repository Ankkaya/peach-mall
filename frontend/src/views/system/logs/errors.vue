<template>
  <PageContainer>
    <SystemLogNav />
    <n-card :bordered="false" class="bg-container transition-theme">
      <n-tabs v-model:value="activeSource" type="line" animated>
        <n-tab-pane name="backend" tab="后端异常">
          <n-alert v-if="backendTable.error.value" type="error" class="mb-4">{{ errorMessage(backendTable.error.value, '获取后端异常失败') }}</n-alert>
          <BaseTable :result="backendTable" :query-fields="backendQueryFields" export-permission="system:log-export" @export="openExport('backend')" />
        </n-tab-pane>
        <n-tab-pane name="frontend" tab="前端异常">
          <n-alert v-if="frontendTable.error.value" type="error" class="mb-4">{{ errorMessage(frontendTable.error.value, '获取前端异常失败') }}</n-alert>
          <BaseTable :result="frontendTable" :query-fields="frontendQueryFields" export-permission="system:log-export" @export="openExport('frontend')" />
        </n-tab-pane>
      </n-tabs>
    </n-card>
    <LogDetailDrawer v-model:show="detailVisible" title="异常详情" :loading="detailLoading" :error="detailError" :sections="detailSections">
      <CorrelationLinks v-if="detail" :request-id="detail.requestId" :trace-id="detail.traceId" :start-time="detailRange.startTime" :end-time="detailRange.endTime" />
    </LogDetailDrawer>
    <n-modal v-model:show="processVisible" preset="card" title="更新异常处理状态" style="width: min(560px, calc(100vw - 24px))">
      <n-form label-placement="top">
        <n-form-item label="处理状态" required>
          <n-select v-model:value="processForm.processStatus" :options="processStatusOptions" />
        </n-form-item>
        <n-form-item label="处理备注">
          <n-input v-model:value="processForm.processNote" type="textarea" :maxlength="1000" show-count placeholder="仅填写脱敏后的处理结论" />
        </n-form-item>
      </n-form>
      <template #footer>
        <n-space justify="end">
          <n-button @click="processVisible = false">取消</n-button>
          <n-button type="primary" :loading="processing" @click="submitProcess">确认更新</n-button>
        </n-space>
      </template>
    </n-modal>
    <AsyncLogExportModal v-model:show="exportVisible" :log-type="exportLogType" :time-range="exportTimeRange" />
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, h, reactive, ref } from 'vue'
import { NButton, NSpace, NTag, useMessage, type DataTableColumns } from 'naive-ui'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import {
  getBackendErrorLogs,
  getErrorLog,
  getFrontendErrorLogs,
  updateErrorStatus,
  type BackendErrorLog,
  type ErrorLog,
  type ErrorSource,
  type FrontendErrorLog,
  type LogProcessStatus,
} from '@/api/system-logs'
import { useTable } from '@/composables/table/useTable'
import { useAuthStore } from '@/store'
import type { TableQueryField } from '@/types/table'
import { createActionColumn, createIndexColumn } from '@/utils/table'
import { pickerRangeToUtc } from '@/utils/log-query'
import AsyncLogExportModal from './components/AsyncLogExportModal.vue'
import CorrelationLinks from './components/CorrelationLinks.vue'
import LogDetailDrawer, { type LogDetailSection } from './components/LogDetailDrawer.vue'
import SystemLogNav from './components/SystemLogNav.vue'
import { createInitialTimeRange, errorMessage, formatLogDateTime, serializeLogFilters, timeRangeField, type LogTimeQuery } from './log-page-utils'

interface ErrorQuery extends LogTimeQuery { processStatus?: LogProcessStatus; fingerprint: string; requestId: string; traceId: string }
const authStore = useAuthStore()
const message = useMessage()
const activeSource = ref<ErrorSource>('backend')
const detailVisible = ref(false)
const detailLoading = ref(false)
const detailError = ref<string | null>(null)
const detail = ref<ErrorLog | null>(null)
const processVisible = ref(false)
const processing = ref(false)
const processTarget = ref<{ source: ErrorSource; id: number } | null>(null)
const processForm = reactive<{ processStatus: LogProcessStatus; processNote: string }>({ processStatus: 'PROCESSING', processNote: '' })
const exportVisible = ref(false)
const exportSource = ref<ErrorSource>('backend')
const exportLogType = computed(() => exportSource.value === 'backend' ? 'backend-error' : 'frontend-error')
const exportTimeRange = computed<[number, number]>(() => exportSource.value === 'backend' ? backendTable.query.value.timeRange : frontendTable.query.value.timeRange)
const processStatusOptions = ['OPEN', 'PROCESSING', 'RESOLVED', 'IGNORED'].map(value => ({ label: value, value }))
const commonFields = (): TableQueryField<ErrorQuery>[] => [
  timeRangeField<ErrorQuery>(),
  { key: 'processStatus', label: '处理状态', type: 'select', options: processStatusOptions },
  { key: 'fingerprint', label: '指纹' }, { key: 'requestId', label: 'requestId' }, { key: 'traceId', label: 'traceId' },
]
const backendQueryFields = commonFields()
const frontendQueryFields = commonFields()

function actionColumn<T extends ErrorLog>(): DataTableColumns<T>[number] {
  return createActionColumn<T>({
    title: '操作', key: 'actions',
    render: row => h(NSpace, { size: 8 }, {
      default: () => [
        h(NButton, { text: true, type: 'primary', onClick: () => void openDetail(row.source, row.id) }, { default: () => '详情' }),
        ...(authStore.hasPermission('system:error-log:process')
          ? [h(NButton, { text: true, type: 'warning', onClick: () => openProcess(row) }, { default: () => '处理' })]
          : []),
      ],
    }),
  }, 2)
}
function sharedColumns<T extends ErrorLog>(sourceSpecific: DataTableColumns<T>): DataTableColumns<T> {
  return [
    createIndexColumn<T>(() => {
      const table = activeSource.value === 'backend' ? backendTable : frontendTable
      return (table.pagination.page - 1) * table.pagination.pageSize
    }),
    { title: '指纹', key: 'fingerprint', width: 170, ellipsis: { tooltip: true } },
    { title: '消息', key: 'message', minWidth: 220, ellipsis: { tooltip: true } },
    ...sourceSpecific,
    { title: '次数', key: 'occurrenceCount', width: 80 },
    { title: '状态', key: 'processStatus', width: 110, render: row => h(NTag, { size: 'small', type: row.processStatus === 'OPEN' ? 'error' : row.processStatus === 'RESOLVED' ? 'success' : 'warning' }, { default: () => row.processStatus }) },
    { title: 'requestId', key: 'requestId', width: 180, ellipsis: { tooltip: true }, render: row => row.requestId || '-' },
    { title: '最近发生', key: 'lastOccurredAt', width: 180, render: row => formatLogDateTime(row.lastOccurredAt) },
    actionColumn<T>(),
  ]
}
const backendColumns = sharedColumns<BackendErrorLog>([
  { title: '异常类', key: 'exceptionClass', width: 160, ellipsis: { tooltip: true } },
  { title: '路由', key: 'route', width: 200, ellipsis: { tooltip: true }, render: row => row.route || '-' },
])
const frontendColumns = sharedColumns<FrontendErrorLog>([
  { title: '页面路由', key: 'route', width: 200, ellipsis: { tooltip: true }, render: row => row.route || '-' },
  { title: '版本', key: 'buildVersion', width: 130 },
])
let backendTable!: ReturnType<typeof useTable<BackendErrorLog, ErrorQuery>>
let frontendTable!: ReturnType<typeof useTable<FrontendErrorLog, ErrorQuery>>
const initialQuery = (): ErrorQuery => ({ timeRange: createInitialTimeRange(), fingerprint: '', requestId: '', traceId: '' })
backendTable = useTable({
  key: 'system-log-backend-errors', initialQuery: initialQuery(), columns: backendColumns, rowKey: 'id',
  pageSizes: [10, 20, 50, 100], serializeQuery: serializeLogFilters, fetch: getBackendErrorLogs,
  onError: error => message.error(errorMessage(error, '获取后端异常失败')),
})
frontendTable = useTable({
  key: 'system-log-frontend-errors', initialQuery: initialQuery(), columns: frontendColumns, rowKey: 'id',
  pageSizes: [10, 20, 50, 100], serializeQuery: serializeLogFilters, fetch: getFrontendErrorLogs,
  onError: error => message.error(errorMessage(error, '获取前端异常失败')),
})
const detailRange = computed(() => pickerRangeToUtc(
  detail.value?.source === 'frontend' ? frontendTable.query.value.timeRange : backendTable.query.value.timeRange,
))
const detailSections = computed<LogDetailSection[]>(() => {
  const row = detail.value
  if (!row) return []
  const base: LogDetailSection[] = [
    { title: '异常摘要', content: { source: row.source, fingerprint: row.fingerprint, message: row.message, route: row.route, occurrenceCount: row.occurrenceCount, firstOccurredAt: row.firstOccurredAt, lastOccurredAt: row.lastOccurredAt } },
    { title: '处理信息', content: { processStatus: row.processStatus, processNote: row.processNote, processedByUserId: row.processedByUserId, processedAt: row.processedAt } },
  ]
  return row.source === 'backend'
    ? [...base, { title: '后端堆栈（已脱敏）', content: row.exceptionStack }]
    : [...base, { title: '前端堆栈（已脱敏）', content: row.stack }, { title: '客户端', content: { buildVersion: row.buildVersion, browser: row.browser } }]
})

async function openDetail(source: ErrorSource, id: number) {
  detailVisible.value = true; detailLoading.value = true; detailError.value = null; detail.value = null
  try { detail.value = await getErrorLog(source, id) } catch (error) { detailError.value = errorMessage(error, '获取详情失败') } finally { detailLoading.value = false }
}
function openProcess(row: ErrorLog) {
  processTarget.value = { source: row.source, id: row.id }
  processForm.processStatus = row.processStatus
  processForm.processNote = row.processNote || ''
  processVisible.value = true
}
async function submitProcess() {
  if (!processTarget.value) return
  processing.value = true
  try {
    await updateErrorStatus(processTarget.value.source, processTarget.value.id, {
      processStatus: processForm.processStatus,
      ...(processForm.processNote.trim() ? { processNote: processForm.processNote.trim() } : {}),
    })
    message.success('异常处理状态已更新')
    processVisible.value = false
    await (processTarget.value.source === 'backend' ? backendTable.getData() : frontendTable.getData())
  } catch (error) { message.error(errorMessage(error, '更新失败')) }
  finally { processing.value = false }
}
function openExport(source: ErrorSource) { exportSource.value = source; exportVisible.value = true }
</script>
