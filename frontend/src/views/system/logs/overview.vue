<template>
  <PageContainer>
    <SystemLogNav />
    <n-alert type="info" :show-icon="true" class="mb-4">
      以下卡片为最近 24 小时各管理日志列表的真实总数，不是 Prometheus 指标；仅查询当前账号有权查看的类别。
    </n-alert>
    <n-grid :cols="4" :x-gap="16" :y-gap="16" responsive="screen" item-responsive>
      <n-grid-item v-for="card in visibleCards" :key="card.key" span="4 s:2 l:1">
        <n-card :bordered="false" class="h-full bg-container transition-theme">
          <n-space vertical>
            <n-text depth="3">{{ card.label }}</n-text>
            <n-spin v-if="card.loading" size="small" />
            <n-text v-else-if="card.error" type="error">加载失败</n-text>
            <n-statistic v-else :value="card.total" />
            <n-button text type="primary" size="small" @click="router.push(card.path)">查看详情</n-button>
          </n-space>
        </n-card>
      </n-grid-item>
    </n-grid>
    <n-card :bordered="false" class="mt-4 bg-container transition-theme" title="运维排障">
      <n-space align="center">
        <n-text v-if="!grafanaUrl" depth="3">Grafana 公共地址未配置或未通过安全校验，深链接已禁用。</n-text>
        <n-button v-else tag="a" :href="grafanaUrl" target="_blank" rel="noopener noreferrer" type="primary" secondary>
          打开 Grafana
        </n-button>
        <n-button :loading="loading" secondary @click="loadCards">刷新 24 小时统计</n-button>
      </n-space>
    </n-card>
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import PageContainer from '@/components/common/PageContainer.vue'
import { useAuthStore } from '@/store'
import {
  getAccessLogs,
  getAlerts,
  getArchives,
  getBackendErrorLogs,
  getFrontendErrorLogs,
  getJobLogs,
  getLoginLogs,
  getOperationLogs,
  type PageResult,
} from '@/api/system-logs'
import { getObservabilityLinkConfig } from '@/api/observability'
import { createDefaultLogTimeRange } from '@/utils/log-query'
import SystemLogNav from './components/SystemLogNav.vue'

interface OverviewCard {
  key: string
  label: string
  path: string
  permission: string
  total: number
  loading: boolean
  error: boolean
  fetch: (range: { startTime: string; endTime: string }) => Promise<PageResult<unknown>>
}

const router = useRouter()
const authStore = useAuthStore()
const loading = ref(false)
const cards = reactive<OverviewCard[]>([
  { key: 'operations', label: '操作审计', path: '/system/logs/operations', permission: 'system:audit:view', total: 0, loading: false, error: false, fetch: range => getOperationLogs({ ...range, page: 1, pageSize: 1 }) },
  { key: 'logins', label: '登录安全', path: '/system/logs/logins', permission: 'system:login-log:view', total: 0, loading: false, error: false, fetch: range => getLoginLogs({ ...range, page: 1, pageSize: 1 }) },
  { key: 'access', label: 'API 访问', path: '/system/logs/access', permission: 'system:access-log:view', total: 0, loading: false, error: false, fetch: range => getAccessLogs({ ...range, page: 1, pageSize: 1 }) },
  { key: 'errors', label: '后端异常', path: '/system/logs/errors', permission: 'system:error-log:view', total: 0, loading: false, error: false, fetch: range => getBackendErrorLogs({ ...range, page: 1, pageSize: 1 }) },
  { key: 'frontend-errors', label: '前端异常', path: '/system/logs/errors', permission: 'system:error-log:view', total: 0, loading: false, error: false, fetch: range => getFrontendErrorLogs({ ...range, page: 1, pageSize: 1 }) },
  { key: 'jobs', label: '任务日志', path: '/system/logs/jobs', permission: 'system:job-log:view', total: 0, loading: false, error: false, fetch: range => getJobLogs({ ...range, page: 1, pageSize: 1 }) },
  { key: 'alerts', label: '告警记录', path: '/system/logs/alerts', permission: 'system:alert:view', total: 0, loading: false, error: false, fetch: range => getAlerts({ ...range, page: 1, pageSize: 1 }) },
  { key: 'archives', label: '归档记录', path: '/system/logs/archives', permission: 'system:log-archive:view', total: 0, loading: false, error: false, fetch: range => getArchives({ ...range, page: 1, pageSize: 1 }) },
])
const visibleCards = computed(() => cards.filter(card => authStore.hasPermission(card.permission)))
const grafanaUrl = getObservabilityLinkConfig().grafanaBaseUrl

async function loadCards() {
  const range = createDefaultLogTimeRange()
  loading.value = true
  await Promise.all(visibleCards.value.map(async card => {
    card.loading = true
    card.error = false
    try { card.total = (await card.fetch(range)).total }
    catch { card.error = true }
    finally { card.loading = false }
  }))
  loading.value = false
}

onMounted(loadCards)
</script>
