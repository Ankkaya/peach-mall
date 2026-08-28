import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { RouteLocationNormalized } from 'vue-router'

export type TabScope = 'tenant' | 'platform'

export interface Tab {
  key: string
  path: string
  title: string
  name: string
  fixed?: boolean
  query?: Record<string, any>
  params?: Record<string, any>
}

interface WorkspaceConfig {
  storageKey: string
  fixedTab: Tab
  accepts: (path: string) => boolean
}

const workspaceConfigs: Record<TabScope, WorkspaceConfig> = {
  tenant: {
    storageKey: 'tenant_workspace_tabs',
    fixedTab: { key: '/dashboard', path: '/dashboard', title: '首页', name: 'dashboard', fixed: true },
    accepts: path => path !== '/platform' && !path.startsWith('/platform/'),
  },
  platform: {
    storageKey: 'platform_workspace_tabs',
    fixedTab: {
      key: '/platform/dashboard', path: '/platform/dashboard', title: '平台总览', name: 'platform-dashboard', fixed: true,
    },
    accepts: path => path === '/platform' || path.startsWith('/platform/'),
  },
}

const createInitialTabs = (): Record<TabScope, Tab[]> => ({
  tenant: [{ ...workspaceConfigs.tenant.fixedTab }],
  platform: [{ ...workspaceConfigs.platform.fixedTab }],
})

export const useTabStore = defineStore('workspace-tabs', () => {
  const tabs = ref<Record<TabScope, Tab[]>>(createInitialTabs())
  const activeTabs = ref<Record<TabScope, string>>({
    tenant: workspaceConfigs.tenant.fixedTab.key,
    platform: workspaceConfigs.platform.fixedTab.key,
  })
  const excludeCache = ref<Record<TabScope, string[]>>({ tenant: [], platform: [] })
  const refreshRevisions = ref<Record<TabScope, Record<string, number>>>({ tenant: {}, platform: {} })

  const tabsFor = (scope: TabScope) => tabs.value[scope]
  const activeTabFor = (scope: TabScope) => activeTabs.value[scope]
  const fixedTabsFor = (scope: TabScope) => tabs.value[scope].filter(tab => tab.fixed)
  const unfixedTabsFor = (scope: TabScope) => tabs.value[scope].filter(tab => !tab.fixed)
  const cachedViewsFor = (scope: TabScope) => tabs.value[scope]
    .filter(tab => !excludeCache.value[scope].includes(tab.name))
    .map(tab => tab.name)
    .filter(Boolean)
  const revisionFor = (scope: TabScope, key: string) => refreshRevisions.value[scope][key] ?? 0

  const persist = (scope: TabScope) => {
    try {
      localStorage.setItem(workspaceConfigs[scope].storageKey, JSON.stringify(tabs.value[scope]))
    } catch {
      // Tabs remain available in memory when storage is unavailable.
    }
  }

  const restoreTabs = (scope: TabScope) => {
    const config = workspaceConfigs[scope]
    try {
      const saved = localStorage.getItem(config.storageKey)
      const parsed = saved ? JSON.parse(saved) as Tab[] : []
      const restored = parsed.filter(tab => (
        !tab.fixed
        && typeof tab.key === 'string'
        && typeof tab.path === 'string'
        && config.accepts(tab.path)
      ))
      tabs.value[scope] = [{ ...config.fixedTab }, ...restored]
    } catch {
      tabs.value[scope] = [{ ...config.fixedTab }]
    }
  }

  const addTab = (scope: TabScope, route: RouteLocationNormalized) => {
    const config = workspaceConfigs[scope]
    if (route.meta?.hidden || !config.accepts(route.path)) return
    const key = route.meta?.multiInstance ? route.fullPath : route.path
    const title = String(route.meta?.title || '未命名')
    const name = String(route.name || route.path)
    const existing = tabs.value[scope].find(tab => tab.key === key)
    if (existing) {
      existing.title = title
      existing.path = route.fullPath
      existing.query = { ...route.query }
      existing.params = { ...route.params }
    } else {
      tabs.value[scope].push({
        key, path: route.fullPath, title, name, fixed: route.path === config.fixedTab.path,
        query: { ...route.query }, params: { ...route.params },
      })
    }
    activeTabs.value[scope] = key
    persist(scope)
  }

  const removeTab = (scope: TabScope, key: string) => {
    const scopedTabs = tabs.value[scope]
    const index = scopedTabs.findIndex(tab => tab.key === key)
    if (index < 0 || scopedTabs[index].fixed) return
    scopedTabs.splice(index, 1)
    if (activeTabs.value[scope] === key) {
      activeTabs.value[scope] = (scopedTabs[index - 1] || scopedTabs[index] || scopedTabs[0]).key
    }
    persist(scope)
  }

  const activateTab = (scope: TabScope, key: string) => {
    if (tabs.value[scope].some(tab => tab.key === key)) activeTabs.value[scope] = key
  }

  const closeOthers = (scope: TabScope, key: string) => {
    if (!tabs.value[scope].some(tab => tab.key === key)) return
    tabs.value[scope] = tabs.value[scope].filter(tab => tab.fixed || tab.key === key)
    activeTabs.value[scope] = key
    persist(scope)
  }

  const closeRight = (scope: TabScope, key: string) => {
    const scopedTabs = tabs.value[scope]
    const index = scopedTabs.findIndex(tab => tab.key === key)
    if (index < 0) return
    const activeWasClosed = scopedTabs.slice(index + 1).some(tab => tab.key === activeTabs.value[scope])
    tabs.value[scope] = scopedTabs.filter((tab, tabIndex) => tab.fixed || tabIndex <= index)
    if (activeWasClosed) activeTabs.value[scope] = key
    persist(scope)
  }

  const closeAll = (scope: TabScope) => {
    tabs.value[scope] = fixedTabsFor(scope)
    activeTabs.value[scope] = workspaceConfigs[scope].fixedTab.key
    persist(scope)
  }

  const setTabOrder = (scope: TabScope, orderedKeys: string[]) => {
    const tabMap = new Map(tabs.value[scope].map(tab => [tab.key, tab]))
    const ordered = orderedKeys.map(key => tabMap.get(key)).filter((tab): tab is Tab => Boolean(tab))
    if (ordered.length === tabs.value[scope].length) {
      tabs.value[scope] = ordered
      persist(scope)
    }
  }

  const refreshTab = (scope: TabScope, key: string) => {
    const tab = tabs.value[scope].find(item => item.key === key)
    if (!tab?.name) return
    if (!excludeCache.value[scope].includes(tab.name)) excludeCache.value[scope].push(tab.name)
    refreshRevisions.value[scope][key] = revisionFor(scope, key) + 1
    setTimeout(() => {
      excludeCache.value[scope] = excludeCache.value[scope].filter(name => name !== tab.name)
    }, 0)
  }

  const clearWorkspace = (scope: TabScope) => {
    tabs.value[scope] = [{ ...workspaceConfigs[scope].fixedTab }]
    activeTabs.value[scope] = workspaceConfigs[scope].fixedTab.key
    excludeCache.value[scope] = []
    refreshRevisions.value[scope] = {}
    try { localStorage.removeItem(workspaceConfigs[scope].storageKey) } catch { /* ignore */ }
  }

  return {
    tabs, activeTabs, excludeCache, tabsFor, activeTabFor, fixedTabsFor, unfixedTabsFor,
    cachedViewsFor, revisionFor, restoreTabs, addTab, removeTab, activateTab, closeOthers,
    closeRight, closeAll, setTabOrder, refreshTab, clearWorkspace,
    workspaceCount: computed(() => tabs.value.tenant.length + tabs.value.platform.length),
  }
})
