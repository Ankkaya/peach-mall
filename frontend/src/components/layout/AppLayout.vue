<template>
  <div
    class="app-layout h-screen flex overflow-hidden bg-layout transition-theme"
    :class="[
      `app-layout--${themeStore.layout.mode}`,
      `app-layout--scroll-${themeStore.layout.scrollMode}`,
    ]"
    :style="layoutStyle"
  >
    <slot name="overlays" />

    <aside
      v-if="showModuleRail"
      class="module-rail shrink-0 flex flex-col items-center transition-theme"
      :class="{ 'module-rail--inverted': themeStore.sider.inverted }"
      @mouseleave="scheduleMixMenuClose"
    >
      <div class="module-rail__brand shrink-0 flex items-center justify-center">
        <div class="sidebar-brand__icon"><n-icon :size="22"><apps-outline /></n-icon></div>
      </div>
      <div class="layout-scrollbar min-h-0 w-full flex-1 overflow-y-auto py-2">
        <button
          v-for="module in moduleOptions"
          :key="module.key"
          type="button"
          class="module-rail__item"
          :class="{ 'module-rail__item--active': module.key === activeModule }"
          @mouseenter="previewMixMenu(module.key)"
          @mouseleave="scheduleMixMenuClose"
          @focus="previewMixMenu(module.key)"
          @blur="scheduleMixMenuClose"
          @click="handleModuleSelect(module.key)"
        >
          <AppIcon :icon="module.icon" :icon-url="module.iconUrl" :alt="module.label" :size="20" />
          <span>{{ module.label }}</span>
        </button>
      </div>

      <div
        v-if="mixPanelVisible"
        class="mix-menu-cascade"
        @mouseenter="cancelMixMenuClose"
        @mouseleave="hideMixMenu"
      >
        <div
          v-for="(panel, panelIndex) in mixMenuPanels"
          :key="`${mixModuleKey}-${panelIndex}`"
          class="mix-menu-popover bg-container transition-theme"
          :class="{ 'mix-menu-popover--inverted': themeStore.sider.inverted }"
          :style="{ width: `${themeStore.sider.mixChildMenuWidth}px` }"
          role="menu"
          :aria-label="`${selectedMixModule?.label || '模块'}第 ${panelIndex + 2} 级菜单`"
        >
          <div class="mix-menu-popover__body layout-scrollbar">
            <button
              v-for="option in panel"
              :key="String(option.key)"
              type="button"
              role="menuitem"
              class="mix-menu-item"
              :class="{
                'mix-menu-item--active': isMixMenuOptionActive(option),
                'mix-menu-item--expanded': mixMenuPath[panelIndex] === option.key,
              }"
              :aria-haspopup="option.children?.length ? 'menu' : undefined"
              :aria-expanded="option.children?.length ? mixMenuPath[panelIndex] === option.key : undefined"
              @mouseenter="handleMixMenuItemEnter(option, panelIndex)"
              @focus="handleMixMenuItemEnter(option, panelIndex)"
              @click="handleMixMenuItemClick(option, panelIndex)"
            >
              <span v-if="option.icon" class="mix-menu-item__icon" aria-hidden="true">
                <component :is="option.icon" />
              </span>
              <span class="mix-menu-item__label">{{ option.label }}</span>
              <n-icon v-if="option.children?.length" class="mix-menu-item__arrow" aria-hidden="true">
                <chevron-forward-outline />
              </n-icon>
            </button>
          </div>
        </div>
      </div>
    </aside>

    <aside
      v-if="!showModuleRail"
      class="layout-sidebar shrink-0 flex flex-col overflow-hidden bg-container transition-theme"
      :class="{ 'layout-sidebar--inverted': themeStore.sider.inverted }"
      :style="{ width: `${sidebarWidth}px` }"
    >
      <div class="sidebar-brand shrink-0 flex items-center px-4 transition-theme">
        <div class="sidebar-brand__icon">
          <n-icon :size="22"><apps-outline /></n-icon>
        </div>
        <h1 v-show="!sidebarCollapsed" class="sidebar-brand__title text-base font-semibold">
          {{ title }}
        </h1>
      </div>
      <div class="layout-scrollbar min-h-0 flex-1 overflow-y-auto py-3">
        <n-menu
          :value="activeMenu"
          :options="menuOptions"
          :default-expanded-keys="defaultExpandedKeys"
          :collapsed="sidebarCollapsed"
          :collapsed-width="sidebarCollapsedWidth"
          :collapsed-icon-size="18"
          :inverted="themeStore.sider.inverted"
          @update:value="handleMenuUpdate"
        />
      </div>
    </aside>

    <main class="layout-main flex-1 min-w-0 min-h-0 flex flex-col bg-layout transition-theme">
      <header
        class="layout-header bg-container shadow-header shrink-0 flex items-center justify-between px-4 z-10 transition-theme"
        :class="{ 'layout-header--sticky': stickyHeader }"
      >
        <div class="header-leading min-w-0 flex flex-1 items-center gap-3">
          <n-tooltip v-if="!showModuleRail" trigger="hover">
            <template #trigger>
              <n-button
                quaternary
                circle
                :aria-label="sidebarCollapsed ? '展开导航菜单' : '折叠导航菜单'"
                @click="sidebarCollapsed = !sidebarCollapsed"
              >
                <template #icon>
                  <n-icon class="sidebar-toggle-icon" :class="{ 'sidebar-toggle-icon--collapsed': sidebarCollapsed }">
                    <menu-outline />
                  </n-icon>
                </template>
              </n-button>
            </template>
            {{ sidebarCollapsed ? '展开导航菜单' : '折叠导航菜单' }}
          </n-tooltip>

          <div v-if="showHeaderModuleSwitcher && moduleOptions.length" class="module-switcher layout-scrollbar">
            <n-button
              v-for="module in moduleOptions"
              :key="module.key"
              quaternary
              size="small"
              class="module-switcher__item"
              :class="{ 'module-switcher__item--active': module.key === activeModule }"
              @click="handleModuleSelect(module.key)"
            >
              <template #icon>
                <AppIcon :icon="module.icon" :icon-url="module.iconUrl" :alt="module.label" :size="17" />
              </template>
              {{ module.label }}
            </n-button>
          </div>

          <n-divider v-if="showHeaderModuleSwitcher && moduleOptions.length" vertical class="module-divider" />

          <n-breadcrumb v-if="themeStore.header.breadcrumb.visible" class="min-w-0">
            <n-breadcrumb-item
              v-for="item in breadcrumbs"
              :key="item.path || item.title"
              class="cursor-pointer"
              @click="emit('breadcrumb-select', item.path)"
            >
              <span class="breadcrumb-label">
                <AppIcon
                  v-if="themeStore.header.breadcrumb.showIcon"
                  :icon="item.icon"
                  :icon-url="item.iconUrl"
                  :alt="item.title"
                  :size="16"
                />
                <span>{{ item.title }}</span>
              </span>
            </n-breadcrumb-item>
          </n-breadcrumb>
        </div>

        <div class="header-actions flex shrink-0 items-center">
          <QuickSearch :options="resolvedSearchOptions" @select="handleMenuUpdate" />
          <slot name="header-actions" />
          <ThemeSchemaSwitch :theme-scheme="themeStore.themeScheme" @switch="themeStore.toggleThemeScheme" />
          <ThemeDrawer />
          <n-dropdown trigger="hover" :options="dropdownOptions" @select="handleUserSelect">
            <div class="user-dropdown-trigger flex items-center gap-2 cursor-pointer">
              <n-avatar :size="32">
                <img v-if="avatarUrl" :src="avatarUrl" :alt="avatarAlt">
                <template #icon><n-icon v-if="!avatarUrl"><person-outline /></n-icon></template>
              </n-avatar>
              <span class="user-name">{{ userName }}</span>
              <n-icon class="user-dropdown-arrow"><chevron-down-outline /></n-icon>
            </div>
          </n-dropdown>
        </div>
      </header>

      <div class="layout-workspace flex-1 min-h-0 flex flex-col">
        <TabBar
          v-if="themeStore.tab.visible"
          class="layout-tabbar"
          :class="{ 'layout-tabbar--sticky': stickyTab }"
          :scope="scope"
          :menu-options="resolvedSearchOptions"
        />
        <div class="content-scrollbar layout-content flex-1 min-h-0">
          <router-view v-slot="{ Component, route: currentRoute }">
            <transition :name="pageTransition" mode="out-in">
              <keep-alive v-if="themeStore.tab.cache" :include="cachedViews">
                <component :is="Component" :key="componentKey(currentRoute)" />
              </keep-alive>
              <component v-else :is="Component" :key="componentKey(currentRoute)" />
            </transition>
          </router-view>
        </div>
      </div>

      <div v-if="themeStore.watermark.visible" class="layout-watermark" aria-hidden="true">
        <span v-for="index in 30" :key="index">{{ themeStore.watermark.text }}</span>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import type { CSSProperties } from 'vue'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import type { DropdownOption, MenuOption } from 'naive-ui'
import { AppsOutline, ChevronDownOutline, ChevronForwardOutline, MenuOutline, PersonOutline } from '@vicons/ionicons5'
import AppIcon from '@/components/common/AppIcon.vue'
import ThemeSchemaSwitch from '@/components/common/ThemeSchemaSwitch.vue'
import TabBar from '@/components/TabBar/index.vue'
import ThemeDrawer from '@/components/layout/theme-drawer/index.vue'
import QuickSearch from '@/components/layout/QuickSearch.vue'
import { useThemeStore } from '@/store/modules/theme'
import { useTabStore, type TabScope } from '@/store/modules/tab'
import { localStg } from '@/utils/storage'
import { APP_TITLE } from '@/constants/app'

interface AppBreadcrumbItem {
  title: string
  path?: string
  icon?: string | null
  iconUrl?: string | null
}

export interface AppModuleOption {
  key: string
  label: string
  icon?: string | null
  iconUrl?: string | null
  children?: MenuOption[]
}

const props = withDefaults(defineProps<{
  scope: TabScope
  title: string
  sidebarStorageKey: string
  activeMenu: string
  menuOptions: MenuOption[]
  breadcrumbs: AppBreadcrumbItem[]
  dropdownOptions: DropdownOption[]
  defaultExpandedKeys?: Array<string | number>
  userName?: string
  avatarUrl?: string
  moduleOptions?: AppModuleOption[]
  activeModule?: string
  showHeaderModuleSwitcher?: boolean
  searchOptions?: MenuOption[]
}>(), {
  defaultExpandedKeys: () => [],
  userName: '',
  avatarUrl: '',
  moduleOptions: () => [],
  activeModule: '',
  showHeaderModuleSwitcher: false,
  searchOptions: () => [],
})

const emit = defineEmits<{
  'menu-select': [key: string | number, item: MenuOption]
  'breadcrumb-select': [path?: string]
  'user-select': [key: string]
  'module-select': [key: string]
}>()

const route = useRoute()
const themeStore = useThemeStore()
const tabStore = useTabStore()
const sidebarCollapsed = ref(localStg.get<boolean>(props.sidebarStorageKey) ?? false)
const mixPanelOpen = ref(false)
const mixModuleKey = ref('')
const mixMenuPath = ref<Array<string | number>>([])
let mixCloseTimer: ReturnType<typeof setTimeout> | null = null

const showModuleRail = computed(() => themeStore.layout.mode === 'vertical-mix' && props.moduleOptions.length > 0)
const sidebarCollapsedWidth = computed(() => themeStore.sider.collapsedWidth)
const sidebarWidth = computed(() => {
  if (sidebarCollapsed.value) return sidebarCollapsedWidth.value
  return themeStore.sider.width
})
const selectedMixModule = computed(() => props.moduleOptions.find(item => item.key === mixModuleKey.value))
const mixMenuOptions = computed(() => selectedMixModule.value?.children?.length
  ? selectedMixModule.value.children
  : selectedMixModule.value?.key === props.activeModule ? props.menuOptions : [])
const mixMenuPanels = computed(() => {
  const panels: MenuOption[][] = [mixMenuOptions.value]
  let currentOptions = mixMenuOptions.value
  for (const key of mixMenuPath.value) {
    const selected = currentOptions.find(option => option.key === key)
    if (!selected?.children?.length) break
    currentOptions = selected.children
    panels.push(currentOptions)
  }
  return panels
})
const mixPanelVisible = computed(() => showModuleRail.value && mixPanelOpen.value && mixMenuOptions.value.length > 0)
const stickyHeader = computed(() => themeStore.layout.scrollMode === 'wrapper' && themeStore.fixedHeaderAndTab)
const stickyTab = computed(() => themeStore.layout.scrollMode === 'wrapper' && themeStore.fixedHeaderAndTab)
const pageTransition = computed(() => themeStore.page.animate ? themeStore.page.animateMode : '')
const cachedViews = computed(() => tabStore.cachedViewsFor(props.scope))
const resolvedSearchOptions = computed(() => props.searchOptions.length ? props.searchOptions : props.menuOptions)
const avatarAlt = computed(() => props.userName ? `${props.userName}的头像` : '用户头像')
const layoutStyle = computed<CSSProperties>(() => ({
  '--header-height': `${themeStore.header.height}px`,
  '--module-rail-width': `${themeStore.sider.mixWidth}px`,
  '--mix-panel-top': `${themeStore.header.height + (themeStore.tab.visible ? 48 : 8)}px`,
  '--sticky-tab-top': stickyHeader.value ? `${themeStore.header.height}px` : '0px',
}))

tabStore.restoreTabs(props.scope)

watch(
  () => route.fullPath,
  () => tabStore.addTab(props.scope, route),
  { immediate: true },
)

watch(sidebarCollapsed, value => localStg.set(props.sidebarStorageKey, value))

watch(
  () => props.breadcrumbs[props.breadcrumbs.length - 1]?.title,
  title => { document.title = title ? `${title} - ${APP_TITLE}` : APP_TITLE },
  { immediate: true },
)

function componentKey(currentRoute: RouteLocationNormalizedLoaded) {
  const tabKey = currentRoute.meta?.multiInstance ? currentRoute.fullPath : currentRoute.path
  return `${currentRoute.fullPath}:${tabStore.revisionFor(props.scope, tabKey)}`
}

function handleMenuUpdate(key: string | number, item: MenuOption) {
  emit('menu-select', key, item)
}

function openMixMenu(key: string) {
  cancelMixMenuClose()
  if (mixModuleKey.value !== key) mixMenuPath.value = []
  mixModuleKey.value = key
  mixPanelOpen.value = true
}

function previewMixMenu(key: string) {
  openMixMenu(key)
}

function hideMixMenu() {
  cancelMixMenuClose()
  mixPanelOpen.value = false
  mixModuleKey.value = ''
  mixMenuPath.value = []
}

function cancelMixMenuClose() {
  if (mixCloseTimer) clearTimeout(mixCloseTimer)
  mixCloseTimer = null
}

function scheduleMixMenuClose() {
  cancelMixMenuClose()
  mixCloseTimer = setTimeout(hideMixMenu, 160)
}

function handleModuleSelect(key: string) {
  emit('module-select', key)
}

function isMixMenuOptionActive(option: MenuOption): boolean {
  if (option.key === props.activeMenu) return true
  return option.children?.some(isMixMenuOptionActive) ?? false
}

function handleMixMenuItemEnter(option: MenuOption, panelIndex: number) {
  cancelMixMenuClose()
  const path = mixMenuPath.value.slice(0, panelIndex)
  if (option.children?.length && option.key !== undefined) path.push(option.key)
  mixMenuPath.value = path
}

function handleMixMenuItemClick(option: MenuOption, panelIndex: number) {
  if (option.children?.length) {
    handleMixMenuItemEnter(option, panelIndex)
    return
  }
  if (option.key === undefined) return
  hideMixMenu()
  handleMenuUpdate(option.key, option)
}

function handleUserSelect(key: string) {
  emit('user-select', key)
}

onBeforeUnmount(cancelMixMenuClose)
</script>

<style scoped>
.app-layout { --header-height: 64px; --module-rail-width: 76px; --mix-panel-top: 112px; --sticky-tab-top: 64px; }
.layout-main { position: relative; overflow: hidden; }
.layout-header { height: var(--header-height); min-height: var(--header-height); }
.sidebar-brand, .module-rail__brand { height: var(--header-height); min-height: var(--header-height); }
.sidebar-brand { gap: 12px; }
.sidebar-brand__icon {
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--platform-radius, 8px);
  color: rgb(var(--primary-color));
  background: color-mix(in srgb, rgb(var(--primary-color)) 12%, transparent);
}
.sidebar-brand__title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: rgb(var(--base-text-color)); }
.layout-sidebar { box-shadow: var(--sider-box-shadow); z-index: 11; }
.layout-sidebar--inverted, .module-rail--inverted { background: rgb(var(--inverted-bg-color)); color: rgba(255,255,255,.9); }
.layout-sidebar--inverted .sidebar-brand__title { color: rgba(255,255,255,.9); }
.layout-sidebar--inverted .sidebar-brand__icon, .module-rail--inverted .sidebar-brand__icon { color: #fff; background: color-mix(in srgb, rgb(var(--primary-color)) 50%, transparent); }
.module-rail { position: relative; width: var(--module-rail-width); overflow: visible; background: rgb(var(--container-bg-color)); box-shadow: var(--sider-box-shadow); z-index: 12; }
.module-rail__item {
  width: calc(100% - 12px);
  min-height: 58px;
  margin: 3px 6px;
  padding: 7px 3px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border: 0;
  border-radius: var(--platform-radius, 8px);
  color: inherit;
  background: transparent;
  cursor: pointer;
  font-size: 12px;
}
.module-rail__item:hover { background: color-mix(in srgb, rgb(var(--primary-color)) 10%, transparent); }
.module-rail__item--active { color: rgb(var(--primary-color)); background: color-mix(in srgb, rgb(var(--primary-color)) 15%, transparent); }
.module-rail--inverted .module-rail__item--active { color: #fff; background: color-mix(in srgb, rgb(var(--primary-color)) 55%, transparent); }
.mix-menu-cascade {
  position: absolute;
  top: var(--mix-panel-top);
  left: calc(100% + 8px);
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.mix-menu-popover {
  min-height: 160px;
  max-height: calc(100vh - var(--mix-panel-top) - 8px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, rgb(var(--base-text-color)) 10%, transparent);
  border-radius: var(--platform-radius, 8px);
  box-shadow: 0 14px 36px rgba(15, 23, 42, .18);
}
.mix-menu-popover--inverted { color: rgba(255,255,255,.9); background: rgb(var(--inverted-bg-color)); border-color: rgba(255,255,255,.1); }
.mix-menu-cascade::before { content: ''; position: absolute; top: 0; right: 100%; width: 8px; height: 100%; }
.mix-menu-popover__body { width: 100%; min-height: 0; padding: 8px 6px; overflow-y: auto; }
.mix-menu-item {
  width: 100%;
  min-height: 36px;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 9px;
  border: 0;
  border-radius: max(4px, calc(var(--platform-radius, 8px) - 2px));
  color: inherit;
  background: transparent;
  cursor: pointer;
  text-align: left;
}
.mix-menu-item:hover, .mix-menu-item:focus-visible, .mix-menu-item--expanded { background: color-mix(in srgb, rgb(var(--primary-color)) 11%, transparent); outline: none; }
.mix-menu-item--active { color: rgb(var(--primary-color)); background: color-mix(in srgb, rgb(var(--primary-color)) 15%, transparent); }
.mix-menu-popover--inverted .mix-menu-item--active { color: #fff; background: color-mix(in srgb, rgb(var(--primary-color)) 48%, transparent); }
.mix-menu-item__icon { width: 18px; height: 18px; flex: 0 0 18px; display: inline-grid; place-items: center; font-size: 18px; }
.mix-menu-item__label { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mix-menu-item__arrow { flex: 0 0 auto; opacity: .62; }
.breadcrumb-label { display: inline-flex; min-width: 0; align-items: center; gap: 6px; }
.sidebar-toggle-icon { transition: transform 0.24s ease; }
.sidebar-toggle-icon--collapsed { transform: rotate(-180deg); }
.user-dropdown-arrow { transition: transform 0.22s ease; }
.user-dropdown-trigger:hover .user-dropdown-arrow { transform: rotate(180deg); }
.module-switcher { display: flex; min-width: 0; max-width: min(42vw, 560px); gap: 4px; overflow-x: auto; scrollbar-width: none; }
.module-switcher::-webkit-scrollbar { display: none; }
.module-switcher__item { flex: 0 0 auto; color: rgb(var(--base-text-color)); opacity: .72; }
.module-switcher__item--active { color: rgb(var(--primary-color)); opacity: 1; background: color-mix(in srgb, rgb(var(--primary-color)) 12%, transparent); }
.module-divider { margin: 0 2px; }
.header-actions { gap: 4px; }
.header-actions :deep(.n-button--circle-type) { width: 36px; height: 36px; font-size: 20px; }
.user-dropdown-trigger { min-height: 36px; margin-left: 4px; }
.user-name { color: rgb(var(--base-text-color)); }
.app-layout--scroll-content .layout-workspace { overflow: hidden; }
.app-layout--scroll-content .layout-content { overflow-y: auto; }
.app-layout--scroll-wrapper .layout-main { overflow-y: auto; }
.app-layout--scroll-wrapper .layout-workspace { min-height: 100%; overflow: visible; flex: none; }
.app-layout--scroll-wrapper .layout-content { overflow: visible; flex: none; min-height: calc(100vh - var(--header-height)); }
.layout-header--sticky { position: sticky; top: 0; }
.layout-tabbar--sticky { position: sticky; top: var(--sticky-tab-top); z-index: 9; }
.layout-watermark { position: absolute; inset: 0; z-index: 8; display: grid; grid-template-columns: repeat(5, minmax(150px, 1fr)); align-content: space-around; justify-items: center; gap: 68px 36px; padding: 70px 20px 20px; overflow: hidden; pointer-events: none; color: rgb(var(--base-text-color)); opacity: .09; }
.layout-watermark span { white-space: nowrap; transform: rotate(-24deg); font-size: 16px; }
.fade-enter-active, .fade-leave-active, .fade-slide-enter-active, .fade-slide-leave-active, .fade-bottom-enter-active, .fade-bottom-leave-active, .fade-scale-enter-active, .fade-scale-leave-active { transition: opacity .2s ease, transform .2s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
.fade-slide-enter-from { opacity: 0; transform: translateX(-14px); }
.fade-slide-leave-to { opacity: 0; transform: translateX(14px); }
.fade-bottom-enter-from { opacity: 0; transform: translateY(14px); }
.fade-bottom-leave-to { opacity: 0; transform: translateY(-8px); }
.fade-scale-enter-from, .fade-scale-leave-to { opacity: 0; transform: scale(.985); }
@media (max-width: 900px) {
  .user-name, .user-dropdown-arrow { display: none; }
  .header-actions { gap: 0; }
}
</style>
