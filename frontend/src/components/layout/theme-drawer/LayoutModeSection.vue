<template>
  <n-divider>布局模式</n-divider>
  <div class="layout-mode-grid" role="radiogroup" aria-label="布局模式">
    <button
      v-for="item in layoutModes"
      :key="item.value"
      type="button"
      role="radio"
      class="layout-mode-option"
      :class="{ 'layout-mode-option--active': themeStore.layout.mode === item.value }"
      :aria-checked="themeStore.layout.mode === item.value"
      @click="themeStore.layout.mode = item.value"
    >
      <span class="layout-preview" :class="`layout-preview--${item.value}`" aria-hidden="true">
        <span class="preview-sider preview-sider--primary" />
        <span class="preview-sider preview-sider--secondary" />
        <span class="preview-header" />
        <span class="preview-main" />
      </span>
      <span>{{ item.label }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { useThemeStore } from '@/store/modules/theme'

const themeStore = useThemeStore()
const layoutModes: Array<{ value: ThemeLayoutMode; label: string }> = [
  { value: 'vertical', label: '纵向' },
  { value: 'vertical-mix', label: '纵向混合' },
]
</script>

<style scoped>
.layout-mode-grid { display: grid; grid-template-columns: repeat(2, 100px); justify-content: center; gap: 20px; }
.layout-mode-option { display: flex; flex-direction: column; align-items: center; gap: 7px; padding: 0; border: 0; color: rgb(var(--base-text-color)); background: transparent; cursor: pointer; font-size: 12px; }
.layout-preview { width: 100px; height: 66px; position: relative; display: grid; gap: 5px; padding: 6px; border: 2px solid transparent; border-radius: 6px; background: color-mix(in srgb, rgb(var(--base-text-color)) 6%, transparent); box-shadow: 0 2px 10px rgba(15, 23, 42, .09); transition: border-color .2s, transform .2s; }
.layout-mode-option:hover .layout-preview { transform: translateY(-1px); }
.layout-mode-option--active .layout-preview { border-color: rgb(var(--primary-color)); }
.preview-sider, .preview-header, .preview-main { display: block; border-radius: 3px; }
.preview-sider { background: color-mix(in srgb, rgb(var(--primary-color)) 55%, transparent); }
.preview-header { background: rgb(var(--primary-color)); }
.preview-main { background: color-mix(in srgb, rgb(var(--primary-color)) 22%, transparent); }
.layout-preview--vertical { grid-template: 14px 1fr / 22px 1fr; }
.layout-preview--vertical .preview-sider--primary { grid-row: 1 / 3; }
.layout-preview--vertical .preview-sider--secondary { display: none; }
.layout-preview--vertical .preview-header { grid-column: 2; }
.layout-preview--vertical .preview-main { grid-column: 2; }
.layout-preview--vertical-mix { grid-template: 14px 1fr / 10px 18px 1fr; }
.layout-preview--vertical-mix .preview-sider--primary { grid-row: 1 / 3; }
.layout-preview--vertical-mix .preview-sider--secondary { grid-row: 1 / 3; }
.layout-preview--vertical-mix .preview-header, .layout-preview--vertical-mix .preview-main { grid-column: 3; }
</style>
