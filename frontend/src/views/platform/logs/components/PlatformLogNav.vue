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
        {{ item.title }}
      </n-button>
    </n-space>
  </n-card>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { usePlatformAuthStore } from '@/store'
import { platformNavigation } from '@/utils/platform-navigation'
import { OBSERVABILITY_MODE } from '@/observability/observability-mode'

const route = useRoute()
const router = useRouter()
const platformAuthStore = usePlatformAuthStore()
const logGroup = platformNavigation(OBSERVABILITY_MODE).find(item => item.key === 'platform-logs')
const visibleItems = computed(() => (
  logGroup?.children?.flatMap(item => (
    item.path && item.permission && platformAuthStore.hasPermission(item.permission)
      ? [{ title: item.title, path: item.path }]
      : []
  )) ?? []
))
</script>
