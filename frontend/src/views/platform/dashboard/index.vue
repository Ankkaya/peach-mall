<template>
  <div class="platform-dashboard page-container space-y-4">
    <n-card class="dashboard-hero bg-container transition-theme" :bordered="false">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 class="mb-1 text-2xl font-bold text-base-text">
            {{ greeting }}，{{ user?.name || user?.username }}
          </h2>
          <p class="text-sm text-base-text-secondary">
            {{ today }} · 掌握平台租户与订阅运行情况
          </p>
        </div>
        <div class="flex items-center gap-2">
          <n-tooltip>
            <template #trigger>
              <n-tag :bordered="false" :type="healthPresentation.type" round>
                <template #icon><AppIcon :icon="healthPresentation.icon" :size="14" /></template>
                {{ healthPresentation.label }}
              </n-tag>
            </template>
            {{ healthPresentation.description }}
          </n-tooltip>
          <n-button quaternary circle :loading="loading" aria-label="刷新总览" @click="loadOverview">
            <template #icon><AppIcon icon="ion:refresh-outline" :size="19" /></template>
          </n-button>
        </div>
      </div>
    </n-card>

    <n-spin :show="loading">
      <n-result
        v-if="loadError && !overview"
        status="error"
        title="总览数据加载失败"
        :description="loadError"
      >
        <template #footer><n-button type="primary" @click="loadOverview">重新加载</n-button></template>
      </n-result>

      <template v-else>
        <n-grid :x-gap="16" :y-gap="16" cols="1 s:2 m:4" responsive="screen">
          <n-gi v-for="item in kpis" :key="item.label">
            <n-card
              hoverable
              class="kpi-card h-full bg-container transition-theme"
              :class="{ 'cursor-pointer': canAccess(item.permission) }"
              :bordered="false"
              @click="navigate(item.to, item.permission)"
            >
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <div class="mb-2 text-sm text-base-text-secondary">{{ item.label }}</div>
                  <div class="text-3xl font-bold" :style="{ color: item.color }">{{ item.value }}</div>
                  <div class="mt-2 text-xs text-base-text-secondary">{{ item.hint }}</div>
                </div>
                <div
                  class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"
                  :style="{ background: item.bg, color: item.color }"
                >
                  <AppIcon :icon="item.icon" :size="24" />
                </div>
              </div>
            </n-card>
          </n-gi>
        </n-grid>

        <n-card title="快捷入口" class="mt-4 bg-container transition-theme" :bordered="false">
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            <button
              v-for="shortcut in visibleShortcuts"
              :key="shortcut.label"
              type="button"
              class="shortcut-item flex flex-col items-center justify-center gap-2 rounded-lg p-3 text-base-text transition-theme"
              @click="router.push(shortcut.to)"
            >
              <span
                class="flex h-10 w-10 items-center justify-center rounded-lg"
                :style="{ background: shortcut.bg, color: shortcut.color }"
              >
                <AppIcon :icon="shortcut.icon" :size="20" />
              </span>
              <span class="text-center text-xs">{{ shortcut.label }}</span>
            </button>
          </div>
        </n-card>

        <n-grid class="mt-4" :x-gap="16" :y-gap="16" cols="1 m:2" responsive="screen">
          <n-gi>
            <n-card title="订阅概况" class="h-full bg-container transition-theme" :bordered="false">
              <template #header-extra>
                <span class="text-xs text-base-text-secondary">未来 30 天到期 {{ overview?.subscriptions.expiringSoon ?? 0 }}</span>
              </template>
              <div class="space-y-4">
                <div v-for="item in subscriptionStates" :key="item.label">
                  <div class="mb-1.5 flex items-center justify-between text-sm">
                    <span class="flex items-center gap-2 text-base-text">
                      <span class="h-2 w-2 rounded-full" :style="{ background: item.color }" />
                      {{ item.label }}
                    </span>
                    <span class="font-medium text-base-text">{{ item.value }}</span>
                  </div>
                  <n-progress
                    type="line"
                    :percentage="item.percentage"
                    :show-indicator="false"
                    :height="7"
                    :color="item.color"
                    rail-color="rgba(128, 128, 128, 0.12)"
                    border-radius="4px"
                  />
                </div>
              </div>

              <n-divider />
              <div class="mb-3 flex items-center justify-between">
                <span class="text-sm font-medium text-base-text">套餐使用</span>
                <n-button v-if="canAccess('platform:plan:view')" text type="primary" @click="router.push('/platform/plans')">
                  查看套餐
                </n-button>
              </div>
              <div v-if="overview?.plans.length" class="plan-grid">
                <div v-for="plan in overview.plans" :key="plan.id" class="plan-item">
                  <span class="truncate text-sm text-base-text-secondary">{{ plan.name }}</span>
                  <strong class="text-base-text">{{ plan.tenantCount }} 家</strong>
                </div>
              </div>
              <n-empty v-else size="small" description="暂无启用套餐" />
            </n-card>
          </n-gi>

          <n-gi>
            <n-card title="最近新增租户" class="h-full bg-container transition-theme" :bordered="false">
              <template #header-extra>
                <n-button v-if="canAccess('platform:tenant:view')" text type="primary" @click="router.push('/platform/tenants')">
                  查看全部
                </n-button>
              </template>
              <n-list v-if="overview?.recentTenants.length" :bordered="false" hoverable>
                <n-list-item
                  v-for="tenant in overview.recentTenants"
                  :key="tenant.id"
                  class="tenant-row"
                  @click="navigate('/platform/tenants', 'platform:tenant:view')"
                >
                  <div class="flex items-center justify-between gap-3">
                    <div class="flex min-w-0 items-center gap-3">
                      <div class="tenant-avatar flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                        <AppIcon icon="ion:business-outline" :size="18" />
                      </div>
                      <div class="min-w-0">
                        <div class="truncate text-sm font-medium text-base-text">{{ tenant.name }}</div>
                        <div class="mt-0.5 truncate text-xs text-base-text-secondary">
                          {{ tenant.code }} · {{ tenant.subscription?.plan.name || '未订阅套餐' }}
                        </div>
                      </div>
                    </div>
                    <div class="shrink-0 text-right">
                      <n-tag size="small" :bordered="false" :type="tenant.isEnabled ? 'success' : 'default'">
                        {{ tenant.isEnabled ? '启用' : '停用' }}
                      </n-tag>
                      <div class="mt-1 text-xs text-base-text-secondary">{{ formatDate(tenant.createdAt) }}</div>
                    </div>
                  </div>
                </n-list-item>
              </n-list>
              <n-empty v-else description="暂无租户数据" />
            </n-card>
          </n-gi>
        </n-grid>
      </template>
    </n-spin>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  NButton,
  NCard,
  NDivider,
  NEmpty,
  NGi,
  NGrid,
  NList,
  NListItem,
  NProgress,
  NResult,
  NSpin,
  NTag,
  NTooltip,
} from 'naive-ui'
import AppIcon from '@/components/common/AppIcon.vue'
import { getPlatformDashboardOverview, getPlatformHealth } from '@/api/platform-dashboard'
import { usePlatformAuthStore } from '@/store'
import type { PlatformSaasApi } from '@/types/api/index.ts'

const router = useRouter()
const platformAuthStore = usePlatformAuthStore()
const user = computed(() => platformAuthStore.user)
const overview = ref<PlatformSaasApi.DashboardOverview | null>(null)
const loading = ref(false)
const loadError = ref('')
const healthStatus = ref<'checking' | 'healthy' | 'degraded'>('checking')

const greeting = computed(() => {
  const hour = new Date().getHours()
  if (hour < 6) return '夜深了'
  if (hour < 9) return '早上好'
  if (hour < 12) return '上午好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  if (hour < 22) return '晚上好'
  return '夜深了'
})

const today = computed(() => {
  const date = new Date()
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${weekdays[date.getDay()]}`
})

const kpis = computed(() => [
  {
    label: '租户总数', value: overview.value?.tenants.total ?? 0,
    hint: `${overview.value?.tenants.active ?? 0} 家正常运营`, icon: 'ion:business-outline',
    color: '#2080f0', bg: 'rgba(32, 128, 240, 0.1)', to: '/platform/tenants', permission: 'platform:tenant:view',
  },
  {
    label: '有效订阅', value: overview.value?.subscriptions.active ?? 0,
    hint: `${overview.value?.subscriptions.expiringSoon ?? 0} 个即将到期`, icon: 'material-symbols:receipt-long-outline',
    color: '#18a058', bg: 'rgba(24, 160, 88, 0.1)', to: '/platform/subscriptions', permission: 'platform:subscription:view',
  },
  {
    label: '平台账号', value: overview.value?.platformAccounts.total ?? 0,
    hint: `${overview.value?.platformAccounts.enabled ?? 0} 个账号已启用`, icon: 'material-symbols:person-outline',
    color: '#8a2be2', bg: 'rgba(138, 43, 226, 0.1)', to: '/platform/accounts', permission: 'platform:account:view',
  },
  {
    label: '本月新增租户', value: overview.value?.tenants.addedThisMonth ?? 0,
    hint: '按自然月统计', icon: 'ion:trending-up-outline',
    color: '#f0a020', bg: 'rgba(240, 160, 32, 0.1)', to: '/platform/tenants', permission: 'platform:tenant:view',
  },
])

const shortcuts = [
  { label: '租户管理', icon: 'ion:business-outline', to: '/platform/tenants', permission: 'platform:tenant:view', color: '#2080f0', bg: 'rgba(32, 128, 240, 0.1)' },
  { label: '套餐管理', icon: 'ion:pricetags-outline', to: '/platform/plans', permission: 'platform:plan:view', color: '#18a058', bg: 'rgba(24, 160, 88, 0.1)' },
  { label: '订阅管理', icon: 'material-symbols:receipt-long-outline', to: '/platform/subscriptions', permission: 'platform:subscription:view', color: '#f0a020', bg: 'rgba(240, 160, 32, 0.1)' },
  { label: '平台账号', icon: 'material-symbols:person-outline', to: '/platform/accounts', permission: 'platform:account:view', color: '#8a2be2', bg: 'rgba(138, 43, 226, 0.1)' },
  { label: '操作审计', icon: 'material-symbols:fact-check-outline', to: '/platform/logs/operations', permission: 'platform:log:audit:view', color: '#00a2ae', bg: 'rgba(0, 162, 174, 0.1)' },
  { label: '登录安全', icon: 'material-symbols:shield-lock-outline', to: '/platform/logs/logins', permission: 'platform:log:login:view', color: '#d03050', bg: 'rgba(208, 48, 80, 0.1)' },
]

const visibleShortcuts = computed(() => shortcuts.filter(item => canAccess(item.permission)))
const healthPresentation = computed(() => {
  if (healthStatus.value === 'healthy') {
    return {
      label: '平台运行正常', type: 'success' as const,
      icon: 'material-symbols:fact-check-outline',
      description: 'PostgreSQL、Redis 与 MinIO 健康检查全部通过',
    }
  }
  if (healthStatus.value === 'degraded') {
    return {
      label: '依赖服务异常', type: 'error' as const,
      icon: 'ion:alert-circle-outline',
      description: '数据库、缓存或对象存储至少有一项未通过健康检查',
    }
  }
  return {
    label: '状态检查中', type: 'info' as const,
    icon: 'ion:pulse-outline',
    description: '正在检查 PostgreSQL、Redis 与 MinIO 连接状态',
  }
})
const subscriptionStates = computed(() => {
  const stats = overview.value?.subscriptions
  const items = [
    { label: '有效订阅', value: stats?.active ?? 0, color: '#18a058' },
    { label: '即将到期', value: stats?.expiringSoon ?? 0, color: '#f0a020' },
    { label: '已过期', value: stats?.expired ?? 0, color: '#d03050' },
    { label: '已取消', value: stats?.canceled ?? 0, color: '#8a2be2' },
  ]
  const max = Math.max(1, ...items.map(item => item.value))
  return items.map(item => ({ ...item, percentage: Math.round(item.value / max * 100) }))
})

function canAccess(permission: string) {
  return platformAuthStore.hasPermission(permission)
}

function navigate(path: string, permission: string) {
  if (canAccess(permission)) router.push(path)
}

function formatDate(value: string) {
  const date = new Date(value)
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

async function loadOverview() {
  loading.value = true
  loadError.value = ''
  healthStatus.value = 'checking'
  const [overviewResult, healthResult] = await Promise.allSettled([
    getPlatformDashboardOverview(),
    getPlatformHealth(),
  ])

  if (overviewResult.status === 'fulfilled') {
    overview.value = overviewResult.value
  } else {
    const error = overviewResult.reason
    loadError.value = error instanceof Error
      ? error.message
      : (error as { message?: string })?.message || '请稍后重试'
  }
  healthStatus.value = healthResult.status === 'fulfilled' && healthResult.value.status === 'ready'
    ? 'healthy'
    : 'degraded'
  loading.value = false
}

onMounted(loadOverview)
</script>

<style scoped>
.dashboard-hero {
  background-image: radial-gradient(circle at 92% 12%, rgba(32, 128, 240, 0.12), transparent 34%);
}

.kpi-card,
.shortcut-item,
.tenant-row {
  transition: transform 0.2s ease, background-color 0.2s ease;
}

.kpi-card.cursor-pointer:hover {
  transform: translateY(-2px);
}

.shortcut-item:hover,
.tenant-row:hover {
  background: var(--n-color-hover, rgba(0, 0, 0, 0.04));
}

.tenant-row {
  cursor: pointer;
}

.tenant-avatar {
  color: #2080f0;
  background: rgba(32, 128, 240, 0.1);
}

.plan-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.plan-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(128, 128, 128, 0.07);
}

.text-base-text-secondary {
  color: var(--n-text-color-3, #909399);
}
</style>
