<template>
  <n-divider>主题模式</n-divider>
  <div class="setting-list">
    <div class="theme-mode-tabs-wrap">
      <n-tabs
        :key="themeStore.themeScheme"
        :value="themeStore.themeScheme"
        type="segment"
        size="small"
        class="theme-mode-tabs"
        @update:value="handleThemeSchemeChange"
      >
        <n-tab
          v-for="(item, key) in themeModeOptions"
          :key="key"
          :name="key"
          :aria-label="item.label"
          :title="item.label"
        >
          <n-icon :size="19" aria-hidden="true"><component :is="item.icon" /></n-icon>
        </n-tab>
      </n-tabs>
    </div>

    <SettingItem v-if="showSiderInverted" label="深色侧边栏">
      <n-switch v-model:value="themeStore.sider.inverted" aria-label="深色侧边栏" />
    </SettingItem>
    <SettingItem label="灰色模式">
      <n-switch :value="themeStore.grayscale" aria-label="灰色模式" @update:value="themeStore.setGrayscale" />
    </SettingItem>
    <SettingItem label="色弱模式">
      <n-switch
        :value="themeStore.colourWeakness"
        aria-label="色弱模式"
        @update:value="themeStore.setColourWeakness"
      />
    </SettingItem>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { Component } from 'vue'
import { ContrastOutline, MoonOutline, SunnyOutline } from '@vicons/ionicons5'
import { useThemeStore } from '@/store/modules/theme'
import SettingItem from './SettingItem.vue'

const themeStore = useThemeStore()
const themeModeOptions: Record<ThemeScheme, { label: string; icon: Component }> = {
  light: { label: '亮色模式', icon: SunnyOutline },
  dark: { label: '暗色模式', icon: MoonOutline },
  auto: { label: '跟随系统', icon: ContrastOutline },
}
const showSiderInverted = computed(() => !themeStore.darkMode)

function handleThemeSchemeChange(value: string | number) {
  themeStore.setThemeScheme(value as ThemeScheme)
}
</script>

<style scoped>
.setting-list { display: flex; flex-direction: column; gap: 16px; }
.theme-mode-tabs-wrap { display: flex; justify-content: center; }
.theme-mode-tabs { width: 214px; }
</style>
