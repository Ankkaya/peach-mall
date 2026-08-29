<template>
  <AppLayout
    scope="platform"
    title="平台控制台"
    sidebar-storage-key="platformSidebarCollapsed"
    :active-menu="activeMenu"
    :menu-options="menuOptions"
    :search-options="searchMenuOptions"
    :breadcrumbs="breadcrumbs"
    :dropdown-options="dropdownOptions"
    :default-expanded-keys="defaultExpandedMenuKeys"
    :module-options="moduleOptions"
    :active-module="activeModule"
    :user-name="user?.name || user?.username || ''"
    @menu-select="handleMenuSelect"
    @breadcrumb-select="handleBreadcrumbClick"
    @user-select="handleSelect"
    @module-select="handleModuleSelect"
  />
</template>

<script setup lang="ts">
import { computed, h } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useMessage } from 'naive-ui'
import type { MenuOption } from 'naive-ui'
import AppLayout from '@/components/layout/AppLayout.vue'
import AppIcon from '@/components/common/AppIcon.vue'
import { usePlatformAuthStore } from '@/store'
import { useTabStore } from '@/store/modules/tab'
import { useThemeStore } from '@/store/modules/theme'
import {
  findPlatformMenuTrail,
  filterPlatformNavigation,
  platformNavigation,
  type PlatformNavigationIcon,
  type PlatformNavigationItem,
} from '@/utils/platform-navigation'
import { OBSERVABILITY_MODE } from '@/observability/observability-mode'

const route = useRoute()
const router = useRouter()
const platformAuthStore = usePlatformAuthStore()
const tabStore = useTabStore()
const themeStore = useThemeStore()
const message = useMessage()
const defaultExpandedMenuKeys = ['platform-system', 'tenant-operations', 'platform-logs']
interface AppBreadcrumbItem {
  title: string
  path?: string
  icon?: string | null
  iconUrl?: string | null
}

const navigationIconTokens: Record<PlatformNavigationIcon, string> = {
  dashboard: 'material-symbols:dashboard-outline',
  settings: 'material-symbols:settings-outline',
  person: 'material-symbols:person-outline',
  menu: 'material-symbols:list-alt-outline',
  business: 'ion:business-outline',
  people: 'material-symbols:groups-outline',
  pricing: 'ion:pricetags-outline',
  receipt: 'material-symbols:receipt-long-outline',
  logs: 'ion:pulse-outline',
  audit: 'material-symbols:fact-check-outline',
  login: 'ion:log-in-outline',
  error: 'ion:alert-circle-outline',
  alert: 'ion:notifications-outline',
  archive: 'ion:archive-outline',
}

const platformMenus = platformNavigation(OBSERVABILITY_MODE)
const user = computed(() => platformAuthStore.user)
const activeMenu = computed(() => route.path)
const breadcrumbs = computed<AppBreadcrumbItem[]>(() => {
  const menuTrail = findPlatformMenuTrail(platformMenus, route.path)
  if (menuTrail.length) {
    return menuTrail.map(item => ({
      title: item.title,
      path: item.path,
      icon: navigationIconTokens[item.icon ?? 'menu'],
    }))
  }
  return route.matched
    .filter(record => record.meta?.title && !record.meta?.hidden)
    .map(record => ({ title: String(record.meta.title), path: record.path, icon: 'material-symbols:list-alt-outline' }))
})

const renderIcon = (icon: PlatformNavigationIcon = 'menu') => (
  () => h(AppIcon, { icon: navigationIconTokens[icon], size: 18 })
)

function mapMenuToOption(menu: PlatformNavigationItem<PlatformNavigationIcon>): MenuOption {
  const children = menu.children?.map(mapMenuToOption)
  return {
    label: menu.title,
    key: menu.path || menu.key || menu.title,
    icon: renderIcon(menu.icon),
    children: children?.length ? children : undefined,
  }
}

const visiblePlatformMenus = computed(() => filterPlatformNavigation(
  platformMenus,
  permission => platformAuthStore.hasPermission(permission),
))

const moduleKey = (menu: PlatformNavigationItem<PlatformNavigationIcon>) => String(menu.key || menu.path || menu.title)
const activeModule = computed(() => {
  const root = findPlatformMenuTrail(visiblePlatformMenus.value, route.path)[0]
  return root ? moduleKey(root) : (visiblePlatformMenus.value[0] ? moduleKey(visiblePlatformMenus.value[0]) : '')
})
const moduleOptions = computed(() => visiblePlatformMenus.value.map(menu => ({
  key: moduleKey(menu),
  label: menu.title,
  icon: navigationIconTokens[menu.icon ?? 'menu'],
  children: menu.children?.length ? menu.children.map(mapMenuToOption) : [mapMenuToOption(menu)],
})))
const menuOptions = computed<MenuOption[]>(() => {
  if (themeStore.layout.mode !== 'vertical-mix') return visiblePlatformMenus.value.map(mapMenuToOption)
  const selected = visiblePlatformMenus.value.find(menu => moduleKey(menu) === activeModule.value)
  if (!selected) return []
  return selected.children?.length ? selected.children.map(mapMenuToOption) : [mapMenuToOption(selected)]
})
const searchMenuOptions = computed<MenuOption[]>(() => visiblePlatformMenus.value.map(mapMenuToOption))

const dropdownOptions = [{ label: '退出登录', key: 'logout' }]

function isKnownRoutePath(path: string) {
  const matched = router.resolve(path).matched
  return matched.length > 0 && !matched.some(record => record.path.includes(':pathMatch'))
}

function handleMenuSelect(key: string | number, item: MenuOption) {
  const path = String(key)
  if (!path.startsWith('/') || item.children?.length) return
  if (!isKnownRoutePath(path)) return message.error(`菜单路径未注册: ${path}`)
  router.push(path).catch(error => message.error(`页面跳转失败: ${error.message}`))
}

function handleBreadcrumbClick(path?: string) {
  if (path && path !== route.path && isKnownRoutePath(path)) router.push(path).catch(() => undefined)
}

function firstMenuPath(menu: PlatformNavigationItem<PlatformNavigationIcon>): string | undefined {
  return menu.path || menu.children?.map(firstMenuPath).find(Boolean)
}

function handleModuleSelect(key: string) {
  const selected = visiblePlatformMenus.value.find(menu => moduleKey(menu) === key)
  const path = selected ? firstMenuPath(selected) : undefined
  if (path && path !== route.path) router.push(path).catch(error => message.error(`页面跳转失败: ${error.message}`))
}

function handleSelect(key: string) {
  if (key !== 'logout') return
  tabStore.clearWorkspace('platform')
  platformAuthStore.logout()
}
</script>
