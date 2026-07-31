<template>
  <PageContainer>
    <SystemLogNav />
    <n-alert type="warning" :show-icon="true" class="mb-4">
      仅 VERIFIED 归档允许下载或恢复。下载地址由后端签发并限制为同源代理路径；恢复必须先 stage，再以 10–500 字原因二次确认 merge。
    </n-alert>
    <n-alert v-if="table.error.value" type="error" class="mb-4">{{ errorMessage(table.error.value, '获取归档记录失败') }}</n-alert>
    <BaseTable :result="table" :query-fields="queryFields" />
    <LogDetailDrawer v-model:show="detailVisible" title="归档详情" :loading="detailLoading" :error="detailError" :sections="detailSections" />
    <n-modal v-model:show="mergeVisible" preset="card" title="二次确认恢复合并" style="width: min(600px, calc(100vw - 24px))">
      <n-alert type="error" :show-icon="true" class="mb-4">
        合并会把 staging 中的日志按 eventId 幂等写回在线库。请确认租户边界、校验和及记录数后继续。
      </n-alert>
      <n-form label-placement="top">
        <n-form-item label="恢复原因（10–500 字）" required>
          <n-input v-model:value="mergeReason" type="textarea" :minlength="10" :maxlength="500" show-count placeholder="说明恢复工单、范围和责任人" />
        </n-form-item>
      </n-form>
      <template #footer>
        <n-space justify="end">
          <n-button @click="mergeVisible = false">取消</n-button>
          <n-button type="error" :loading="merging" :disabled="!validMergeReason" @click="submitMerge">确认合并</n-button>
        </n-space>
      </template>
    </n-modal>
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, h, ref } from 'vue'
import { NButton, NSpace, NTag, useDialog, useMessage, type DataTableColumns } from 'naive-ui'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import {
  getArchive,
  getArchiveDownload,
  getArchives,
  mergeArchiveRestore,
  stageArchiveRestore,
  type LogArchive,
} from '@/api/system-logs'
import { navigateToSafeLogDownload } from '@/api/observability'
import { useTable } from '@/composables/table/useTable'
import { useAuthStore } from '@/store'
import type { TableQueryField } from '@/types/table'
import { createActionColumn, createIndexColumn } from '@/utils/table'
import LogDetailDrawer, { type LogDetailSection } from './components/LogDetailDrawer.vue'
import SystemLogNav from './components/SystemLogNav.vue'
import { createInitialTimeRange, errorMessage, formatLogDateTime, serializeLogFilters, timeRangeField, type LogTimeQuery } from './log-page-utils'

type ArchiveQuery = LogTimeQuery
const authStore = useAuthStore()
const dialog = useDialog()
const message = useMessage()
const detailVisible = ref(false)
const detailLoading = ref(false)
const detailError = ref<string | null>(null)
const detail = ref<LogArchive | null>(null)
const downloadingId = ref<string | null>(null)
const stagingId = ref<string | null>(null)
const stagedArchives = ref(new Set<string>())
const mergeVisible = ref(false)
const merging = ref(false)
const mergeTarget = ref<string | null>(null)
const mergeReason = ref('')
const validMergeReason = computed(() => {
  const length = mergeReason.value.trim().length
  return length >= 10 && length <= 500
})
const queryFields: TableQueryField<ArchiveQuery>[] = [timeRangeField<ArchiveQuery>()]
let table!: ReturnType<typeof useTable<LogArchive, ArchiveQuery>>

function statusType(status: string): 'success' | 'error' | 'warning' | 'default' {
  if (status === 'VERIFIED') return 'success'
  if (status === 'FAILED') return 'error'
  if (status === 'RUNNING') return 'warning'
  return 'default'
}
const columns: DataTableColumns<LogArchive> = [
  createIndexColumn(() => (table.pagination.page - 1) * table.pagination.pageSize),
  { title: '归档 ID', key: 'archiveId', width: 200, ellipsis: { tooltip: true } },
  { title: '日志类型', key: 'logType', width: 150 },
  { title: '状态', key: 'status', width: 110, render: row => h(NTag, { size: 'small', type: statusType(row.status) }, { default: () => row.status }) },
  { title: '记录数', key: 'recordCount', width: 100 },
  { title: '范围开始', key: 'rangeStart', width: 180, render: row => formatLogDateTime(row.rangeStart) },
  { title: '范围结束', key: 'rangeEnd', width: 180, render: row => formatLogDateTime(row.rangeEnd) },
  { title: '验证时间', key: 'verifiedAt', width: 180, render: row => formatLogDateTime(row.verifiedAt) },
  createActionColumn({
    title: '操作', key: 'actions',
    render: row => h(NSpace, { size: 8 }, { default: () => [
      h(NButton, { text: true, type: 'primary', onClick: () => void openDetail(row.id) }, { default: () => '详情' }),
      h(NButton, { text: true, type: 'primary', disabled: row.status !== 'VERIFIED', loading: downloadingId.value === row.archiveId, onClick: () => void download(row.archiveId) }, { default: () => '下载' }),
      ...(authStore.hasPermission('system:log-archive:manage') ? [
        h(NButton, { text: true, type: 'warning', disabled: row.status !== 'VERIFIED', loading: stagingId.value === row.archiveId, onClick: () => confirmStage(row) }, { default: () => 'Stage' }),
        h(NButton, { text: true, type: 'error', disabled: row.status !== 'VERIFIED' || !stagedArchives.value.has(row.archiveId), onClick: () => openMerge(row.archiveId) }, { default: () => 'Merge' }),
      ] : []),
    ] }),
  }, 4),
]
table = useTable({
  key: 'system-log-archives', initialQuery: { timeRange: createInitialTimeRange() }, columns, rowKey: 'id',
  pageSizes: [10, 20, 50, 100], serializeQuery: serializeLogFilters, fetch: getArchives,
  onError: error => message.error(errorMessage(error, '获取归档记录失败')),
})
const detailSections = computed<LogDetailSection[]>(() => detail.value ? [
  { title: '归档清单', content: { archiveId: detail.value.archiveId, actorDomain: detail.value.actorDomain, logType: detail.value.logType, status: detail.value.status, rangeStart: detail.value.rangeStart, rangeEnd: detail.value.rangeEnd, recordCount: detail.value.recordCount, formatVersion: detail.value.formatVersion } },
  { title: '完整性校验', content: { sha256: detail.value.sha256, verifiedAt: detail.value.verifiedAt } },
  ...(detail.value.error ? [{ title: '归档错误（已脱敏）', content: detail.value.error }] : []),
] : [])
async function openDetail(id: number) {
  detailVisible.value = true; detailLoading.value = true; detailError.value = null; detail.value = null
  try { detail.value = await getArchive(id) } catch (error) { detailError.value = errorMessage(error, '获取详情失败') } finally { detailLoading.value = false }
}
async function download(archiveId: string) {
  downloadingId.value = archiveId
  try {
    const result = await getArchiveDownload(archiveId)
    if (!navigateToSafeLogDownload(result.url)) throw new Error('后端返回了不安全的下载地址')
  } catch (error) { message.error(errorMessage(error, '下载失败')) }
  finally { downloadingId.value = null }
}
function confirmStage(row: LogArchive) {
  dialog.warning({
    title: '确认写入恢复 staging',
    content: `将重新读取并校验归档 ${row.archiveId}，校验通过后写入临时 staging；此步骤不会修改在线日志。`,
    positiveText: '确认 Stage', negativeText: '取消',
    onPositiveClick: () => stage(row.archiveId),
  })
}
async function stage(archiveId: string) {
  stagingId.value = archiveId
  try {
    const result = await stageArchiveRestore(archiveId)
    stagedArchives.value = new Set([...stagedArchives.value, archiveId])
    message.success(`Stage 完成，本次新增 ${result.stagedCount} 条`)
  } catch (error) { message.error(errorMessage(error, 'Stage 失败')) }
  finally { stagingId.value = null }
}
function openMerge(archiveId: string) { mergeTarget.value = archiveId; mergeReason.value = ''; mergeVisible.value = true }
async function submitMerge() {
  if (!mergeTarget.value || !validMergeReason.value) return
  merging.value = true
  try {
    const result = await mergeArchiveRestore(mergeTarget.value, mergeReason.value.trim())
    stagedArchives.value = new Set([...stagedArchives.value].filter(id => id !== mergeTarget.value))
    message.success(`合并完成，本次恢复 ${result.mergedCount} 条`)
    mergeVisible.value = false
    await table.getData()
  } catch (error) { message.error(errorMessage(error, 'Merge 失败')) }
  finally { merging.value = false }
}
</script>

