<template>
  <n-tooltip trigger="hover">
    <template #trigger>
      <n-button quaternary circle aria-label="主题配置" @click="visible = true">
        <template #icon><n-icon :size="20"><color-palette-outline /></n-icon></template>
      </n-button>
    </template>
    主题配置
  </n-tooltip>

  <n-drawer v-model:show="visible" :width="360" display-directive="show">
    <n-drawer-content title="主题配置" closable :native-scrollbar="false">
      <ThemeModeSection />
      <LayoutModeSection />
      <ThemeColorSection />
      <PageFunctionSection />
      <template #footer><ConfigOperation /></template>
    </n-drawer-content>
  </n-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { ColorPaletteOutline } from '@vicons/ionicons5'
import ThemeModeSection from './ThemeModeSection.vue'
import LayoutModeSection from './LayoutModeSection.vue'
import ThemeColorSection from './ThemeColorSection.vue'
import PageFunctionSection from './PageFunctionSection.vue'
import ConfigOperation from './ConfigOperation.vue'

const visible = ref(false)
</script>
