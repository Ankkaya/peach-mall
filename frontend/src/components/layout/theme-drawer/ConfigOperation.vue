<template>
  <div class="config-operation">
    <n-button type="error" ghost @click="handleReset">重置配置</n-button>
    <n-button type="primary" @click="handleCopy">复制配置</n-button>
  </div>
</template>

<script setup lang="ts">
import { useMessage } from 'naive-ui'
import { useThemeStore } from '@/store/modules/theme'

const themeStore = useThemeStore()
const message = useMessage()

function handleReset() {
  themeStore.resetStore()
  message.success('主题配置已重置')
}

async function handleCopy() {
  try {
    await navigator.clipboard.writeText(themeStore.settingsJson)
    message.success('主题配置已复制')
  } catch {
    message.error('主题配置复制失败')
  }
}
</script>

<style scoped>
.config-operation { width: 100%; display: flex; justify-content: space-between; }
</style>
