<template>
  <n-space vertical :size="8">
    <n-space v-if="requestId" align="center" :wrap="true">
      <n-text depth="3">requestId</n-text>
      <n-code :code="requestId" word-wrap />
      <n-button text type="primary" size="small" @click="copy(requestId, 'requestId')">复制</n-button>
      <n-button
        v-if="logsUrl"
        tag="a"
        :href="logsUrl"
        target="_blank"
        rel="noopener noreferrer"
        text
        type="primary"
        size="small"
      >
        Grafana 日志
      </n-button>
      <n-tooltip v-else trigger="hover">
        <template #trigger><n-button text size="small" disabled>Grafana 未配置</n-button></template>
        未配置安全的 Grafana 公共地址
      </n-tooltip>
    </n-space>
    <n-space v-if="traceId" align="center" :wrap="true">
      <n-text depth="3">traceId</n-text>
      <n-code :code="traceId" word-wrap />
      <n-button text type="primary" size="small" @click="copy(traceId, 'traceId')">复制</n-button>
      <n-button
        v-if="traceUrl"
        tag="a"
        :href="traceUrl"
        target="_blank"
        rel="noopener noreferrer"
        text
        type="primary"
        size="small"
      >
        Grafana Trace
      </n-button>
      <n-tooltip v-else trigger="hover">
        <template #trigger><n-button text size="small" disabled>Grafana 未配置</n-button></template>
        未配置安全的 Grafana 公共地址或 traceId 格式无效
      </n-tooltip>
    </n-space>
    <n-text v-if="!requestId && !traceId" depth="3">无关联 requestId / traceId</n-text>
  </n-space>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useMessage } from 'naive-ui'
import { getGrafanaLogsLink, getGrafanaTraceLink } from '@/api/observability'
import { createDefaultLogTimeRange } from '@/utils/log-query'

const props = defineProps<{
  requestId?: string | null
  traceId?: string | null
  startTime?: string | null
  endTime?: string | null
}>()

const message = useMessage()
const fallbackRange = createDefaultLogTimeRange()
const logsUrl = computed(() => props.requestId
  ? getGrafanaLogsLink(
      props.requestId,
      props.startTime || fallbackRange.startTime,
      props.endTime || fallbackRange.endTime,
    )
  : null)
const traceUrl = computed(() => props.traceId ? getGrafanaTraceLink(props.traceId) : null)

async function copy(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value)
    message.success(`${label} 已复制`)
  } catch {
    message.error('复制失败，请手动复制')
  }
}
</script>

