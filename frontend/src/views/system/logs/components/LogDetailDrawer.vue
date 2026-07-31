<template>
  <n-drawer :show="show" :width="drawerWidth" @update:show="emit('update:show', $event)">
    <n-drawer-content :title="title" closable>
      <n-spin :show="loading">
        <n-alert v-if="error" type="error" :show-icon="true" class="mb-4">{{ error }}</n-alert>
        <slot />
        <n-empty v-if="!loading && !error && sections.length === 0 && !$slots.default" description="暂无详情" />
        <n-space v-else vertical :size="16" class="mt-4">
          <section v-for="section in sections" :key="section.title" class="log-detail-section">
            <n-text strong>{{ section.title }}</n-text>
            <pre class="log-detail-section__content">{{ formatContent(section.content) }}</pre>
          </section>
        </n-space>
      </n-spin>
    </n-drawer-content>
  </n-drawer>
</template>

<script setup lang="ts">
export type LogDetailValue = string | number | boolean | null | undefined
  | LogDetailValue[]
  | { [key: string]: LogDetailValue }
export interface LogDetailSection {
  title: string
  content: LogDetailValue
}

const props = withDefaults(defineProps<{
  show: boolean
  title: string
  loading?: boolean
  error?: string | null
  sections?: readonly LogDetailSection[]
  width?: number
}>(), {
  loading: false,
  error: null,
  sections: () => [],
  width: 720,
})

const emit = defineEmits<{ 'update:show': [value: boolean] }>()
const viewportWidth = typeof window === 'undefined' ? props.width : window.innerWidth - 24
const drawerWidth = Math.min(props.width, Math.max(360, viewportWidth))

function formatContent(value: LogDetailValue): string {
  if (value === null || value === undefined || value === '') return '-'
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value, null, 2)
}
</script>

<style scoped>
.log-detail-section__content {
  max-height: 320px;
  margin-top: 8px;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  border-radius: 8px;
  background: rgba(148, 163, 184, 0.12);
  padding: 12px;
  font-size: 12px;
  line-height: 1.6;
}
</style>
