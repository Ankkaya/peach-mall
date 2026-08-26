<template>
  <PageContainer>
    <n-alert v-if="table.error.value" type="error" class="mb-4">{{ errorMessage(table.error.value, '获取平台登录日志失败') }}</n-alert>
    <BaseTable :result="table" :query-fields="queryFields" export-permission="platform:log:export" :permission-checker="platformAuthStore.hasPermission" @export="exportVisible = true" />
    <LogDetailDrawer v-model:show="detailVisible" title="平台登录安全详情" :loading="detailLoading" :error="detailError" :sections="detailSections">
      <CorrelationLinks v-if="detail" :request-id="detail.requestId" :trace-id="detail.traceId" :start-time="detailRange.startTime" :end-time="detailRange.endTime" />
    </LogDetailDrawer>
    <PlatformAsyncLogExportModal v-model:show="exportVisible" :log-types="exportTypes" :time-range="table.query.value.timeRange" />
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, h, onMounted, ref } from 'vue'
import { NButton, NTag, NTooltip, useMessage, type DataTableColumns } from 'naive-ui'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { getPlatformLogin, getPlatformLogins, type PlatformLoginLog, type PlatformLoginType } from '@/api/platform-logs'
import { getPlatformAccounts } from '@/api/platform-accounts'
import { useTable } from '@/composables/table/useTable'
import { usePlatformAuthStore } from '@/store'
import type { TableQueryField } from '@/types/table'
import { createActionColumn, createDefaultHiddenColumn, createIndexColumn } from '@/utils/table'
import { getLoginReasonLabel, getLoginTypeLabel, loginReasonOptions, loginTypeOptions } from '@/utils/platform-display'
import { pickerRangeToUtc } from '@/utils/log-query'
import CorrelationLinks from '@/views/system/logs/components/CorrelationLinks.vue'
import LogDetailDrawer, { type LogDetailSection } from '@/views/system/logs/components/LogDetailDrawer.vue'
import { createInitialTimeRange, errorMessage, formatLogDateTime, serializeLogFilters, timeRangeField, type LogTimeQuery } from '@/views/system/logs/log-page-utils'
import PlatformAsyncLogExportModal, { type PlatformLogExportOption } from './components/PlatformAsyncLogExportModal.vue'

interface LoginQuery extends LogTimeQuery {
  userId?: number
  type?: PlatformLoginType
  success?: boolean
  reasonCode?: string
  requestId: string
  traceId: string
}

const platformAuthStore = usePlatformAuthStore()
const message = useMessage()
const exportVisible = ref(false)
const exportTypes: readonly PlatformLogExportOption[] = [{ label: '平台登录安全', value: 'login-security' }]
const detailVisible = ref(false)
const detailLoading = ref(false)
const detailError = ref<string | null>(null)
const detail = ref<PlatformLoginLog | null>(null)
const platformAccountOptions = ref<Array<{ label: string; value: number }>>([])
const queryFields = computed<TableQueryField<LoginQuery>[]>(() => [
  timeRangeField<LoginQuery>(),
  { key: 'userId', label: '平台用户', type: 'select', options: platformAccountOptions.value },
  { key: 'type', label: '类型', type: 'select', options: loginTypeOptions },
  { key: 'success', label: '结果', type: 'select', options: [{ label: '成功', value: true }, { label: '失败', value: false }] },
  { key: 'reasonCode', label: '原因', type: 'select', options: loginReasonOptions },
  { key: 'requestId', label: '请求 ID', placeholder: '请输入 requestId', advanced: true },
  { key: 'traceId', label: '链路 ID', placeholder: '请输入 traceId', advanced: true },
])
let table!: ReturnType<typeof useTable<PlatformLoginLog, LoginQuery>>
const columns: DataTableColumns<PlatformLoginLog> = [
  createIndexColumn(() => (table.pagination.page - 1) * table.pagination.pageSize),
  { title: '平台用户', key: 'username', width: 130, render: row => row.username || '-' },
  { title: '类型', key: 'type', width: 130, render: row => h(NTooltip, null, { trigger: () => getLoginTypeLabel(row.type), default: () => row.type }) },
  { title: '结果', key: 'success', width: 90, render: row => h(NTag, { size: 'small', type: row.success ? 'success' : 'error' }, { default: () => row.success ? '成功' : '失败' }) },
  { title: '原因', key: 'reasonCode', width: 160, render: row => h(NTooltip, null, { trigger: () => getLoginReasonLabel(row.reasonCode), default: () => row.reasonCode || '-' }) },
  { title: 'IP', key: 'ip', width: 150, render: row => row.ip?.replace(/^::ffff:/, '') || '-' },
  createDefaultHiddenColumn({ title: '消息', key: 'message', minWidth: 180, ellipsis: { tooltip: true }, render: row => row.message || '-' }),
  createDefaultHiddenColumn({ title: '请求 ID', key: 'requestId', width: 180, ellipsis: { tooltip: true }, render: row => row.requestId || '-' }),
  { title: '时间', key: 'createdAt', width: 180, render: row => formatLogDateTime(row.createdAt) },
  createActionColumn({ title: '操作', key: 'actions', render: row => h(NButton, { text: true, type: 'primary', onClick: () => void openDetail(row.id) }, { default: () => '详情' }) }, 1),
]
table = useTable({
  key: 'platform-log-logins',
  initialQuery: { timeRange: createInitialTimeRange(), requestId: '', traceId: '' },
  columns,
  rowKey: 'id',
  pageSizes: [10, 20, 50, 100],
  serializeQuery: serializeLogFilters,
  fetch: getPlatformLogins,
  onError: error => message.error(errorMessage(error, '获取平台登录日志失败')),
})

onMounted(async () => {
  try {
    platformAccountOptions.value = (await getPlatformAccounts()).map(account => ({
      label: `${account.name || account.username}（${account.username}）`,
      value: account.id,
    }))
  } catch {
    platformAccountOptions.value = []
  }
})
const detailRange = computed(() => pickerRangeToUtc(table.query.value.timeRange))
const detailSections = computed<LogDetailSection[]>(() => detail.value ? [
  { title: '安全事件', content: { eventId: detail.value.eventId, type: detail.value.type, success: detail.value.success, reasonCode: detail.value.reasonCode, message: detail.value.message } },
  { title: '客户端信息（已脱敏）', content: { ip: detail.value.ip, userAgent: detail.value.userAgent, platformUserId: detail.value.platformUserId, username: detail.value.username } },
] : [])

async function openDetail(id: number) {
  detailVisible.value = true
  detailLoading.value = true
  detailError.value = null
  detail.value = null
  try { detail.value = await getPlatformLogin(id) }
  catch (error) { detailError.value = errorMessage(error, '获取详情失败') }
  finally { detailLoading.value = false }
}
</script>
