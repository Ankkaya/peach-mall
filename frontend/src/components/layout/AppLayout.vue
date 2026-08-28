<template>
  <div class="h-screen flex overflow-hidden bg-layout transition-theme">
    <slot name="overlays" />

    <aside
      class="layout-sidebar shrink-0 flex flex-col overflow-hidden bg-container transition-theme"
      :style="{ width: `${sidebarWidth}px` }"
    >
      <div class="sidebar-brand h-16 shrink-0 flex items-center px-4 transition-theme">
        <div class="sidebar-brand__icon">
          <n-icon :size="22"><apps-outline /></n-icon>
        </div>
        <h1 v-show="!sidebarCollapsed" class="sidebar-brand__title text-base font-semibold text-base-text">
          {{ title }}
        </h1>
      </div>

      <div class="layout-scrollbar min-h-0 flex-1 overflow-y-auto py-3">
        <n-menu
          :value="activeMenu"
          :options="menuOptions"
          :default-expanded-keys="defaultExpandedKeys"
          :collapsed="sidebarCollapsed"
          :collapsed-width="SIDEBAR_COLLAPSED_WIDTH"
          :collapsed-icon-size="18"
          @update:value="handleMenuUpdate"
        />
      </div>
    </aside>

    <main class="flex-1 flex min-w-0 min-h-0 flex-col overflow-hidden bg-layout transition-theme">
      <header class="bg-container shadow-header h-16 shrink-0 flex items-center justify-between px-4 z-10 transition-theme">
        <div class="min-w-0 flex items-center gap-3">
          <n-button quaternary circle aria-label="折叠菜单" @click="sidebarCollapsed = !sidebarCollapsed">
            <template #icon>
              <n-icon class="sidebar-toggle-icon" :class="{ 'sidebar-toggle-icon--collapsed': sidebarCollapsed }">
                <menu-outline />
              </n-icon>
            </template>
          </n-button>

          <div v-if="navigationMode === 'module' && moduleOptions.length" class="module-switcher layout-scrollbar">
            <n-button
              v-for="module in moduleOptions"
              :key="module.key"
              quaternary
              size="small"
              class="module-switcher__item"
              :class="{ 'module-switcher__item--active': module.key === activeModule }"
              @click="emit('module-select', module.key)"
            >
              <template #icon>
                <AppIcon :icon="module.icon" :icon-url="module.iconUrl" :alt="module.label" :size="17" />
              </template>
              {{ module.label }}
            </n-button>
          </div>

          <n-divider v-if="navigationMode === 'module' && moduleOptions.length" vertical class="module-divider" />

          <n-breadcrumb class="min-w-0">
            <n-breadcrumb-item
              v-for="item in breadcrumbs"
              :key="item.path || item.title"
              class="cursor-pointer"
              @click="emit('breadcrumb-select', item.path)"
            >
              <span class="breadcrumb-label">
                <AppIcon :icon="item.icon" :icon-url="item.iconUrl" :alt="item.title" :size="16" />
                <span>{{ item.title }}</span>
              </span>
            </n-breadcrumb-item>
          </n-breadcrumb>
        </div>

        <div class="flex shrink-0 items-center gap-2">
          <QuickSearch :options="resolvedSearchOptions" @select="handleMenuUpdate" />
          <slot name="header-actions" />
          <ThemeSchemaSwitch :theme-scheme="themeStore.themeScheme" @switch="themeStore.toggleThemeScheme" />
          <n-dropdown trigger="hover" :options="dropdownOptions" @select="handleUserSelect">
            <div class="user-dropdown-trigger flex items-center gap-2 cursor-pointer">
              <n-avatar :size="32">
                <img v-if="avatarUrl" :src="avatarUrl" :alt="userName || '用户头像'">
                <template #icon><n-icon v-if="!avatarUrl"><person-outline /></n-icon></template>
              </n-avatar>
              <span class="text-base-text">{{ userName }}</span>
              <n-icon class="user-dropdown-arrow"><chevron-down-outline /></n-icon>
            </div>
          </n-dropdown>
        </div>
      </header>

      <div class="flex-1 flex min-h-0 flex-col overflow-hidden">
        <TabBar :scope="scope" />
        <div class="content-scrollbar flex-1 overflow-y-auto">
          <router-view v-slot="{ Component, route: currentRoute }">
            <keep-alive :include="cachedViews">
              <component :is="Component" :key="componentKey(currentRoute)" />
            </keep-alive>
          </router-view>
        </div>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import type { DropdownOption, MenuOption } from 'naive-ui'
import { AppsOutline, ChevronDownOutline, MenuOutline, PersonOutline } from '@vicons/ionicons5'
import AppIcon from '@/components/common/AppIcon.vue'
import ThemeSchemaSwitch from '@/components/common/ThemeSchemaSwitch.vue'
import TabBar from '@/components/TabBar/index.vue'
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
  navigationMode?: 'module' | 'all'
  moduleOptions?: AppModuleOption[]
  activeModule?: string
  searchOptions?: MenuOption[]
}>(), {
  defaultExpandedKeys: () => [],
  userName: '',
  avatarUrl: '',
  navigationMode: 'all',
  moduleOptions: () => [],
  activeModule: '',
  searchOptions: () => [],
})

const emit = defineEmits<{
  'menu-select': [key: string | number, item: MenuOption]
  'breadcrumb-select': [path?: string]
  'user-select': [key: string]
  'module-select': [key: string]
}>()

const SIDEBAR_COLLAPSED_WIDTH = 64
const SIDEBAR_EXPANDED_WIDTH = 208
const route = useRoute()
const themeStore = useThemeStore()
const tabStore = useTabStore()
const sidebarCollapsed = ref(localStg.get<boolean>(props.sidebarStorageKey) ?? false)
const sidebarWidth = computed(() => sidebarCollapsed.value ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_EXPANDED_WIDTH)
const cachedViews = computed(() => tabStore.cachedViewsFor(props.scope))
const resolvedSearchOptions = computed(() => props.searchOptions.length ? props.searchOptions : props.menuOptions)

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

function handleUserSelect(key: string) {
  emit('user-select', key)
}
</script>

<style scoped>
.sidebar-brand { gap: 12px; }
.sidebar-brand__icon {
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  color: var(--primary-color);
  background: color-mix(in srgb, var(--primary-color) 12%, transparent);
}
.sidebar-brand__title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.layout-sidebar { box-shadow: 8px 0 18px rgba(15, 23, 42, 0.06); z-index: 11; }
:global(.dark) .layout-sidebar { box-shadow: 8px 0 20px rgba(2, 6, 23, 0.28); }
.breadcrumb-label { display: inline-flex; min-width: 0; align-items: center; gap: 6px; }
.sidebar-toggle-icon { transition: transform 0.24s ease; }
.sidebar-toggle-icon--collapsed { transform: rotate(-180deg); }
.user-dropdown-arrow { transition: transform 0.22s ease; }
.user-dropdown-trigger:hover .user-dropdown-arrow { transform: rotate(180deg); }
.module-switcher {
  display: flex;
  min-width: 0;
  max-width: min(48vw, 620px);
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;
}
.module-switcher::-webkit-scrollbar { display: none; }
.module-switcher__item { flex: 0 0 auto; color: rgb(var(--base-text-color)); opacity: 0.72; }
.module-switcher__item--active {
  color: rgb(var(--primary-color));
  opacity: 1;
  background: color-mix(in srgb, rgb(var(--primary-color)) 12%, transparent);
}
.module-divider { margin: 0 2px; }
</style>
