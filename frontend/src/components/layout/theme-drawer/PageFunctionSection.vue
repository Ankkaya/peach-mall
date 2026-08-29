<template>
  <n-divider>页面功能</n-divider>
  <div class="setting-list">
    <SettingItem label="滚动模式">
      <n-select v-model:value="themeStore.layout.scrollMode" :options="scrollOptions" size="small" class="setting-control" />
    </SettingItem>
    <SettingItem label="页面切换动画">
      <n-switch v-model:value="themeStore.page.animate" aria-label="页面切换动画" />
    </SettingItem>
    <SettingItem v-if="themeStore.page.animate" label="页面切换动画类型">
      <n-select v-model:value="themeStore.page.animateMode" :options="animationOptions" size="small" class="setting-control" />
    </SettingItem>
    <SettingItem v-if="themeStore.layout.scrollMode === 'wrapper'" label="固定头部和标签栏">
      <n-switch v-model:value="themeStore.fixedHeaderAndTab" aria-label="固定头部和标签栏" />
    </SettingItem>
    <SettingItem label="头部高度">
      <n-input-number v-model:value="themeStore.header.height" :min="48" :max="88" size="small" class="setting-control" />
    </SettingItem>
    <SettingItem label="显示面包屑">
      <n-switch v-model:value="themeStore.header.breadcrumb.visible" aria-label="显示面包屑" />
    </SettingItem>
    <SettingItem v-if="themeStore.header.breadcrumb.visible" label="显示面包屑图标">
      <n-switch v-model:value="themeStore.header.breadcrumb.showIcon" aria-label="显示面包屑图标" />
    </SettingItem>
    <SettingItem label="显示标签栏">
      <n-switch v-model:value="themeStore.tab.visible" aria-label="显示标签栏" />
    </SettingItem>
    <SettingItem v-if="themeStore.tab.visible" label="标签栏信息缓存">
      <n-switch v-model:value="themeStore.tab.cache" aria-label="标签栏信息缓存" />
    </SettingItem>
    <SettingItem v-if="showSiderWidth" label="侧边栏宽度">
      <n-input-number v-model:value="themeStore.sider.width" :min="176" :max="320" size="small" class="setting-control" />
    </SettingItem>
    <SettingItem v-if="showSiderWidth" label="侧边栏折叠宽度">
      <n-input-number v-model:value="themeStore.sider.collapsedWidth" :min="52" :max="88" size="small" class="setting-control" />
    </SettingItem>
    <SettingItem v-if="isMixLayout" label="混合布局侧栏宽度">
      <n-input-number v-model:value="themeStore.sider.mixWidth" :min="64" :max="120" size="small" class="setting-control" />
    </SettingItem>
    <SettingItem v-if="themeStore.layout.mode === 'vertical-mix'" label="混合布局菜单宽度">
      <n-input-number v-model:value="themeStore.sider.mixChildMenuWidth" :min="176" :max="280" size="small" class="setting-control" />
    </SettingItem>
    <SettingItem label="基础字号">
      <n-input-number v-model:value="themeStore.fontSize" :min="12" :max="18" size="small" class="setting-control" />
    </SettingItem>
    <SettingItem label="页面密度">
      <n-select v-model:value="themeStore.density" :options="densityOptions" size="small" class="setting-control" />
    </SettingItem>
    <SettingItem label="组件圆角">
      <n-input-number v-model:value="themeStore.borderRadius" :min="2" :max="16" size="small" class="setting-control" />
    </SettingItem>
    <SettingItem label="表单打开方式">
      <n-select v-model:value="themeStore.dialogStyle" :options="dialogStyleOptions" size="small" class="setting-control" />
    </SettingItem>
    <SettingItem label="显示全屏水印">
      <n-switch v-model:value="themeStore.watermark.visible" aria-label="显示全屏水印" />
    </SettingItem>
    <SettingItem v-if="themeStore.watermark.visible" label="水印文字">
      <n-input v-model:value="themeStore.watermark.text" size="small" maxlength="32" class="setting-control" />
    </SettingItem>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useThemeStore } from '@/store/modules/theme'
import SettingItem from './SettingItem.vue'

const themeStore = useThemeStore()
const showSiderWidth = computed(() => themeStore.layout.mode === 'vertical')
const isMixLayout = computed(() => themeStore.layout.mode.includes('mix'))
const scrollOptions = [{ label: '主体滚动', value: 'content' }, { label: '外层滚动', value: 'wrapper' }]
const animationOptions = [
  { label: '淡入淡出', value: 'fade' },
  { label: '滑动', value: 'fade-slide' },
  { label: '底部淡入', value: 'fade-bottom' },
  { label: '缩放', value: 'fade-scale' },
]
const densityOptions = [{ label: '紧凑', value: 'compact' }, { label: '舒适', value: 'comfortable' }, { label: '宽松', value: 'spacious' }]
const dialogStyleOptions = [{ label: '自适应', value: 'adaptive' }, { label: '统一使用弹框', value: 'modal' }, { label: '统一使用抽屉', value: 'drawer' }]
</script>

<style scoped>
.setting-list { display: flex; flex-direction: column; gap: 12px; }
.setting-control { width: 128px; }
</style>
