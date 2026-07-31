<template>
  <PageContainer>
    <SystemLogNav />
    <n-alert v-if="table.error.value" type="error" class="mb-4">{{ errorMessage(table.error.value, '获取告警记录失败') }}</n-alert>
    <BaseTable :result="table" :query-fields="queryFields" export-permission="system:log-export" @export="exportVisible = true" />
    <LogDetailDrawer v-model:show="detailVisible" title="告警详情" :loading="detailLoading" :error="detailError" :sections="detailSections" />
    <n-modal v-model:show="ackVisible" preset="card" title="确认告警" style="width: min(540px, calc(100vw - 24px))">
      <n-alert type="warning" :show-icon="true" class="mb-4">确认只改变管理状态，不会停止 Grafana 告警规则。</n-alert>
      <n-form label-placement="top">
        <n-form-item label="确认备注">
          <n-input v-model:value="ackNote" type="textarea" :maxlength="1000" show-count placeholder="填写脱敏后的处置说明" />
        </n-form-item>
      </n-form>
      <template #footer>
        <n-space justify="end">
          <n-button @click="ackVisible = false">取消</n-button>
          <n-button type="warning" :loading="acknowledging" @click="submitAcknowledge">确认告警</n-button>
        </n-space>
      </template>
    </n-modal>
    <AsyncLogExportModal v-model:show="exportVisible" log-type="alert" :time-range="table.query.value.timeRange" />
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, h, ref } from 'vue'
import { NButton, NSpace, NTag, useMessage, type DataTableColumns } from 'naive-ui'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { acknowledgeAlert, getAlert, getAlerts, type AlertLifecycle, type AlertLog } from '@/api/system-logs'
import { useTable } from '@/composables/table/useTable'
import { useAuthStore } from '@/store'
import type { TableQueryField } from '@/types/table'
import { createActionColumn, createIndexColumn } from '@/utils/table'
import AsyncLogExportModal from './components/AsyncLogExportModal.vue'
import LogDetailDrawer, { type LogDetailSection } from './components/LogDetailDrawer.vue'
import SystemLogNav from './components/SystemLogNav.vue'
import { createInitialTimeRange, errorMessage, formatLogDateTime, serializeLogFilters, timeRangeField, type LogTimeQuery } from './log-page-utils'

interface AlertQuery extends LogTimeQuery { lifecycle?: AlertLifecycle; fingerprint: string; severity: string }
const authStore = useAuthStore()
const message = useMessage()
const exportVisible = ref(false)
const detailVisible = ref(false)
const detailLoading = ref(false)
const detailError = ref<string | null>(null)
const detail = ref<AlertLog | null>(null)
const ackVisible = ref(false)
const acknowledging = ref(false)
const ackTarget = ref<number | null>(null)
const ackNote = ref('')
const queryFields: TableQueryField<AlertQuery>[] = [
  timeRangeField<AlertQuery>(),
  { key: 'lifecycle', label: '生命周期', type: 'select', options: ['FIRING', 'RESOLVED', 'ACKNOWLEDGED'].map(value => ({ label: value, value })) },
  { key: 'severity', label: '严重级别' }, { key: 'fingerprint', label: '指纹' },
]
let table!: ReturnType<typeof useTable<AlertLog, AlertQuery>>
const columns: DataTableColumns<AlertLog> = [
  createIndexColumn(() => (table.pagination.page - 1) * table.pagination.pageSize),
  { title: '规则', key: 'ruleName', minWidth: 190, ellipsis: { tooltip: true } },
  { title: '级别', key: 'severity', width: 100, render: row => row.severity || '-' },
  { title: '状态', key: 'lifecycle', width: 130, render: row => h(NTag, { size: 'small', type: row.lifecycle === 'FIRING' ? 'error' : row.lifecycle === 'RESOLVED' ? 'success' : 'warning' }, { default: () => row.lifecycle }) },
  { title: '指纹', key: 'fingerprint', width: 180, ellipsis: { tooltip: true } },
  { title: '重复次数', key: 'repeatCount', width: 100 },
  { title: '通知状态', key: 'notificationStatus', width: 120, render: row => row.notificationStatus || '-' },
  { title: '开始时间', key: 'startsAt', width: 180, render: row => formatLogDateTime(row.startsAt) },
  createActionColumn({
    title: '操作', key: 'actions',
    render: row => h(NSpace, { size: 8 }, { default: () => [
      h(NButton, { text: true, type: 'primary', onClick: () => void openDetail(row.id) }, { default: () => '详情' }),
      ...(authStore.hasPermission('system:alert:ack') && row.lifecycle !== 'ACKNOWLEDGED'
        ? [h(NButton, { text: true, type: 'warning', onClick: () => openAcknowledge(row.id) }, { default: () => '确认' })]
        : []),
    ] }),
  }, 2),
]
table = useTable({
  key: 'system-log-alerts', initialQuery: { timeRange: createInitialTimeRange(), fingerprint: '', severity: '' },
  columns, rowKey: 'id', pageSizes: [10, 20, 50, 100], serializeQuery: serializeLogFilters, fetch: getAlerts,
  onError: error => message.error(errorMessage(error, '获取告警记录失败')),
})
const detailSections = computed<LogDetailSection[]>(() => detail.value ? [
  { title: '告警摘要', content: { eventId: detail.value.eventId, ruleName: detail.value.ruleName, fingerprint: detail.value.fingerprint, severity: detail.value.severity, lifecycle: detail.value.lifecycle, startsAt: detail.value.startsAt, resolvedAt: detail.value.resolvedAt, repeatCount: detail.value.repeatCount } },
  { title: '标签（已脱敏）', content: detail.value.labels },
  { title: '注解（已脱敏）', content: detail.value.annotations },
  { title: '确认与通知', content: { acknowledgedAt: detail.value.acknowledgedAt, acknowledgedByUserId: detail.value.acknowledgedByUserId, acknowledgeNote: detail.value.acknowledgeNote, notificationStatus: detail.value.notificationStatus } },
] : [])
async function openDetail(id: number) {
  detailVisible.value = true; detailLoading.value = true; detailError.value = null; detail.value = null
  try { detail.value = await getAlert(id) } catch (error) { detailError.value = errorMessage(error, '获取详情失败') } finally { detailLoading.value = false }
}
function openAcknowledge(id: number) { ackTarget.value = id; ackNote.value = ''; ackVisible.value = true }
async function submitAcknowledge() {
  if (!ackTarget.value) return
  acknowledging.value = true
  try {
    await acknowledgeAlert(ackTarget.value, ackNote.value.trim() ? { note: ackNote.value.trim() } : {})
    message.success('告警已确认')
    ackVisible.value = false
    await table.getData()
  } catch (error) { message.error(errorMessage(error, '确认告警失败')) }
  finally { acknowledging.value = false }
}
</script>

