<template>
  <n-modal :show="show" preset="card" title="异步导出日志" style="width: min(560px, calc(100vw - 24px))" @update:show="close">
    <n-alert type="info" :show-icon="true" class="mb-4">
      导出由后端异步生成脱敏 NDJSON.GZ 文件，任务及下载申请均受权限控制并记录审计。
    </n-alert>
    <n-descriptions :column="1" bordered size="small">
      <n-descriptions-item label="日志类型">{{ logType }}</n-descriptions-item>
      <n-descriptions-item label="UTC 开始">{{ utcRange.startTime }}</n-descriptions-item>
      <n-descriptions-item label="UTC 结束">{{ utcRange.endTime }}</n-descriptions-item>
      <n-descriptions-item label="任务 ID">{{ state.jobId || '-' }}</n-descriptions-item>
      <n-descriptions-item label="状态">{{ state.status || '尚未申请' }}</n-descriptions-item>
      <n-descriptions-item label="记录数">{{ state.recordCount ?? '-' }}</n-descriptions-item>
      <n-descriptions-item v-if="state.error" label="错误">{{ state.error }}</n-descriptions-item>
    </n-descriptions>
    <template #footer>
      <n-space justify="end">
        <n-button @click="close(false)">关闭</n-button>
        <n-button v-if="state.status === 'COMPLETED'" type="primary" :loading="downloading" @click="download">安全下载</n-button>
        <n-button
          v-else
          type="primary"
          :loading="requesting || polling"
          :disabled="Boolean(state.jobId) && state.status !== 'FAILED'"
          @click="requestExport"
        >
          {{ state.status === 'FAILED' ? '重新申请' : '申请导出' }}
        </n-button>
      </n-space>
    </template>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useMessage } from 'naive-ui'
import {
  getLogExportDownload,
  getLogExportStatus,
  requestLogExport,
  type ExportLogType,
  type ExportStatus,
} from '@/api/system-logs'
import { navigateToSafeLogDownload } from '@/api/observability'
import { pickerRangeToUtc } from '@/utils/log-query'
import { errorMessage } from '../log-page-utils'

const props = defineProps<{
  show: boolean
  logType: ExportLogType
  timeRange: [number, number]
}>()
const emit = defineEmits<{ 'update:show': [value: boolean] }>()
const message = useMessage()
const requesting = ref(false)
const polling = ref(false)
const downloading = ref(false)
const state = reactive<{
  jobId: string
  status: ExportStatus | ''
  recordCount: number | null
  error: string | null
}>({ jobId: '', status: '', recordCount: null, error: null })
const utcRange = computed(() => pickerRangeToUtc(props.timeRange))
let timer: ReturnType<typeof setTimeout> | null = null

watch(() => props.show, visible => {
  if (visible) reset()
  else stopPolling()
})
onBeforeUnmount(stopPolling)

function reset() {
  state.jobId = ''
  state.status = ''
  state.recordCount = null
  state.error = null
}

function close(value: boolean) {
  if (!value) stopPolling()
  emit('update:show', value)
}

function stopPolling() {
  polling.value = false
  if (timer) clearTimeout(timer)
  timer = null
}

async function requestExport() {
  requesting.value = true
  reset()
  try {
    const result = await requestLogExport({ logType: props.logType, ...utcRange.value })
    state.jobId = result.jobId
    state.status = result.status
    message.success('导出任务已提交')
    await poll()
  } catch (error) {
    state.error = errorMessage(error, '导出申请失败')
    message.error(state.error)
  } finally {
    requesting.value = false
  }
}

async function poll() {
  if (!state.jobId || !props.show) return
  polling.value = true
  try {
    const result = await getLogExportStatus(state.jobId)
    state.status = result.status
    state.recordCount = result.recordCount
    state.error = result.error
    if (result.status === 'COMPLETED') {
      stopPolling()
      message.success('导出文件已生成')
      return
    }
    if (result.status === 'FAILED') {
      stopPolling()
      return
    }
    timer = setTimeout(() => void poll(), 1500)
  } catch (error) {
    stopPolling()
    state.error = errorMessage(error, '查询导出状态失败')
    message.error(state.error)
  }
}

async function download() {
  downloading.value = true
  try {
    const result = await getLogExportDownload(state.jobId)
    if (!navigateToSafeLogDownload(result.url)) throw new Error('后端返回了不安全的下载地址')
  } catch (error) {
    message.error(errorMessage(error, '下载失败'))
  } finally {
    downloading.value = false
  }
}
</script>
