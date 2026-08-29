<template>
  <n-divider>主题颜色</n-divider>
  <div class="setting-list">
    <n-tooltip placement="top-start">
      <template #trigger>
        <SettingItem label="应用推荐算法的颜色">
          <n-switch
            :value="themeStore.recommendColor"
            aria-label="应用推荐算法的颜色"
            @update:value="themeStore.setRecommendColor"
          />
        </SettingItem>
      </template>
      <p class="recommend-color-tip">
        <span>推荐颜色的算法参照</span>
        <br>
        <n-button
          text
          tag="a"
          href="https://uicolors.app/create"
          target="_blank"
          rel="noopener noreferrer"
          class="recommend-color-tip__link"
        >
          https://uicolors.app/create
        </n-button>
      </p>
    </n-tooltip>

    <SettingItem v-for="item in colorItems" :key="item.key" :label="item.label">
      <template v-if="item.key === 'info'" #suffix>
        <n-checkbox v-model:checked="themeStore.isInfoFollowPrimary">跟随主色</n-checkbox>
      </template>
      <div class="color-control">
        <span
          class="color-preview"
          :style="{ backgroundColor: themeStore.themeColors[item.key] }"
          aria-hidden="true"
        />
        <n-color-picker
          class="color-picker"
          :value="themeStore.themeColors[item.key]"
          :disabled="item.key === 'info' && themeStore.isInfoFollowPrimary"
          :show-alpha="false"
          :modes="['hex']"
          :swatches="swatches"
          @update:value="themeStore.updateThemeColor(item.key, $event)"
        />
      </div>
    </SettingItem>
  </div>
</template>

<script setup lang="ts">
import { useThemeStore } from '@/store/modules/theme'
import SettingItem from './SettingItem.vue'

const themeStore = useThemeStore()
const colorItems: Array<{ key: App.Theme.ThemeColorKey; label: string }> = [
  { key: 'primary', label: '主色' },
  { key: 'info', label: '信息色' },
  { key: 'success', label: '成功色' },
  { key: 'warning', label: '警告色' },
  { key: 'error', label: '错误色' },
]
const swatches = [
  '#3B82F6', '#6366F1', '#8B5CF6', '#A855F7', '#0EA5E9', '#06B6D4', '#F43F5E', '#EF4444',
  '#EC4899', '#D946EF', '#F97316', '#F59E0B', '#EAB308', '#84CC16', '#22C55E', '#10B981',
]
</script>

<style scoped>
.setting-list { display: flex; flex-direction: column; gap: 12px; }
.color-control { width: 126px; min-width: 0; display: flex; align-items: center; gap: 8px; }
.color-preview { width: 22px; height: 22px; flex: 0 0 22px; border: 2px solid rgba(148, 163, 184, .35); border-radius: 50%; box-shadow: inset 0 0 0 2px rgba(255,255,255,.28); }
.color-picker { width: 96px; min-width: 0; }
.color-picker :deep(.n-color-picker-trigger) { width: 100%; box-sizing: border-box; overflow: hidden; }
.color-picker :deep(.n-color-picker-trigger__value) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
.recommend-color-tip { margin: 0; }
.recommend-color-tip__link { color: #9ca3af; }
</style>
