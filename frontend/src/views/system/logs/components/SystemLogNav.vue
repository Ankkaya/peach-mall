<template>
  <n-card :bordered="false" class="mb-4 bg-container transition-theme" content-style="padding: 12px 16px">
    <n-space :wrap="true" :size="8">
      <n-button
        v-for="item in visibleItems"
        :key="item.path"
        :type="route.path === item.path ? 'primary' : 'default'"
        :secondary="route.path !== item.path"
        size="small"
        @click="router.push(item.path)"
      >
        {{ item.label }}
      </n-button>
    </n-space>
  </n-card>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/store'
import {
  OBSERVABILITY_MODE,
  isObservabilityPathAvailable,
} from '@/observability/observability-mode'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const items = [
  { label: '总览', path: '/system/logs/overview', permission: 'system:observability:overview' },
  { label: '操作审计', path: '/system/logs/operations', permission: 'system:audit:view' },
  { label: '登录安全', path: '/system/logs/logins', permission: 'system:login-log:view' },
  { label: 'API 访问', path: '/system/logs/access', permission: 'system:access-log:view' },
  { label: '异常中心', path: '/system/logs/errors', permission: 'system:error-log:view' },
  { label: '任务日志', path: '/system/logs/jobs', permission: 'system:job-log:view' },
  { label: '告警记录', path: '/system/logs/alerts', permission: 'system:alert:view' },
  { label: '归档管理', path: '/system/logs/archives', permission: 'system:log-archive:view' },
] as const
const visibleItems = computed(() => items.filter(item => (
  isObservabilityPathAvailable(item.path, OBSERVABILITY_MODE)
  && authStore.hasPermission(item.permission)
)))
</script>
