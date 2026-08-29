<template>
  <AppLayout
    scope="tenant"
    :title="APP_TITLE"
    sidebar-storage-key="layoutSidebarCollapsed"
    :active-menu="activeMenu"
    :menu-options="menuOptions"
    :search-options="searchMenuOptions"
    :breadcrumbs="breadcrumbs"
    :dropdown-options="dropdownOptions"
    :module-options="moduleOptions"
    :active-module="activeModule"
    show-header-module-switcher
    :user-name="user?.name || user?.username || ''"
    :avatar-url="userAvatarUrl"
    @menu-select="handleMenuSelect"
    @breadcrumb-select="handleBreadcrumbClick"
    @user-select="handleSelect"
    @module-select="handleModuleSelect"
  >
    <template #overlays>
      <n-modal v-model:show="profileDialogVisible" title="个人信息" preset="card" style="width: 520px">
        <n-form v-if="profileEditing" ref="profileFormRef" :model="profileForm" :rules="profileRules" label-width="70px">
          <n-form-item label="用户名"><n-input :value="user?.username || ''" disabled /></n-form-item>
          <n-form-item label="姓名" path="name"><n-input v-model:value="profileForm.name" placeholder="请输入姓名" /></n-form-item>
          <n-form-item label="邮箱" path="email"><n-input v-model:value="profileForm.email" placeholder="请输入邮箱" /></n-form-item>
        </n-form>
        <n-descriptions v-else label-placement="left" :column="1" bordered>
          <n-descriptions-item label="用户名">{{ user?.username || '-' }}</n-descriptions-item>
          <n-descriptions-item label="姓名">{{ user?.name || '-' }}</n-descriptions-item>
          <n-descriptions-item label="邮箱">{{ user?.email || '-' }}</n-descriptions-item>
          <n-descriptions-item label="角色">{{ userRoleNames || '-' }}</n-descriptions-item>
        </n-descriptions>
        <template #footer>
          <n-space justify="end">
            <template v-if="profileEditing">
              <n-button @click="cancelProfileEdit">取消</n-button>
              <n-button type="primary" :loading="profileSubmitting" @click="saveProfile">保存</n-button>
            </template>
            <template v-else>
              <n-button @click="profileDialogVisible = false">关闭</n-button>
              <n-button type="primary" @click="startProfileEdit">编辑</n-button>
            </template>
          </n-space>
        </template>
      </n-modal>

      <n-modal v-model:show="tenantDialogVisible" title="切换租户" preset="card" style="width: 420px">
        <n-form :model="tenantForm" label-placement="top">
          <n-form-item label="租户 ID"><n-input v-model:value="tenantForm.tenantId" placeholder="请输入租户 ID" /></n-form-item>
        </n-form>
        <template #footer>
          <n-space justify="end">
            <n-button @click="tenantDialogVisible = false">取消</n-button>
            <n-button type="primary" @click="handleTenantSwitch">确定</n-button>
          </n-space>
        </template>
      </n-modal>
    </template>
  </AppLayout>
</template>

<script setup lang="ts">
import { computed, h, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { NIcon, useMessage } from 'naive-ui'
import type { FormInst, FormRules, MenuOption } from 'naive-ui'
import { ListOutline } from '@vicons/ionicons5'
import AppLayout from '@/components/layout/AppLayout.vue'
import AppIcon from '@/components/common/AppIcon.vue'
import { useAuthStore } from '@/store'
import { useTabStore } from '@/store/modules/tab'
import type { Menu } from '@/types'
import { APP_TITLE } from '@/constants/app'
import { resolveFileUrl } from '@/utils/file-url'
import { getTenantId, normalizeTenantId, setTenantId } from '@/utils/tenant'
import { updateCurrentUser } from '@/api/user'
import { isTenantNavigationPath } from '@/utils/platform-navigation'
import { OBSERVABILITY_MODE, isObservabilityPathAvailable } from '@/observability/observability-mode'
import { useThemeStore } from '@/store/modules/theme'
import { findFirstMenuPath, findModuleForPath, getBusinessModules } from '@/utils/tenant-modules'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const tabStore = useTabStore()
const themeStore = useThemeStore()
const message = useMessage()
const profileDialogVisible = ref(false)
const profileEditing = ref(false)
const profileSubmitting = ref(false)
const profileFormRef = ref<FormInst>()
const profileForm = reactive({ name: '', email: '' })
const profileRules: FormRules = {
  email: [{ type: 'email', message: '请输入正确的邮箱格式', trigger: ['blur', 'input'] }],
}
const tenantDialogVisible = ref(false)
const tenantForm = reactive({ tenantId: getTenantId() })
interface AppBreadcrumbItem {
  title: string
  path?: string
  icon?: string | null
  iconUrl?: string | null
}
const user = computed(() => authStore.user)
const userAvatarUrl = computed(() => resolveFileUrl(user.value?.avatarUrl))
const userRoleNames = computed(() => authStore.user?.roles?.map(role => role.name).filter(Boolean).join('、') || '')
const activeMenu = computed(() => route.path)
const activeModule = ref('')
const navigationMode = computed(() => themeStore.layout.mode === 'vertical-mix' ? 'module' : 'all')

const breadcrumbs = computed<AppBreadcrumbItem[]>(() => {
  if (route.path === '/dashboard') {
    return [{ title: '首页', path: '/dashboard', icon: 'material-symbols:home-outline' }]
  }
  const menuTrail = authStore.findMenuTrail(route.path)
  if (menuTrail.length) {
    return menuTrail.map(menu => ({ title: menu.name, path: menu.path, icon: menu.icon, iconUrl: menu.iconUrl }))
  }
  return route.matched
    .filter(record => record.meta?.title && !record.meta?.hidden)
    .map(record => ({ title: String(record.meta.title), path: record.path, icon: 'material-symbols:list-alt-outline' }))
})

const renderIcon = (menu?: Pick<Menu, 'icon' | 'iconUrl'>) => {
  if (menu?.iconUrl || menu?.icon) {
    return () => h(AppIcon, { icon: menu.icon, iconUrl: menu.iconUrl, size: 18, alt: menu.icon })
  }
  return () => h(NIcon, null, { default: () => h(ListOutline) })
}

const isVisibleMenu = (menu: Menu) => (
  !menu.hidden && menu.type !== 'button' && isTenantNavigationPath(menu.path)
  && isObservabilityPathAvailable(menu.path, OBSERVABILITY_MODE)
)

const mapMenuToOption = (menu: Menu): MenuOption => {
  const children = menu.children?.filter(isVisibleMenu).map(mapMenuToOption)
  return {
    label: menu.name,
    key: menu.path || String(menu.id),
    icon: renderIcon(menu),
    children: children?.length ? children : undefined,
  }
}

const businessModules = computed(() => getBusinessModules(authStore.menus)
  .filter(module => Boolean(findFirstMenuPath(module))))

const moduleOptions = computed(() => businessModules.value.map(module => ({
  key: module.code,
  label: module.name,
  icon: module.icon,
  iconUrl: module.iconUrl,
  children: (module.children || []).filter(isVisibleMenu).map(mapMenuToOption),
})))

const menuOptions = computed<MenuOption[]>(() => {
  const home = { label: '首页', key: '/dashboard', icon: renderIcon({ icon: 'material-symbols:home-outline' }) }
  if (navigationMode.value === 'all') {
    return [home, ...authStore.menus.filter(isVisibleMenu).map(mapMenuToOption)]
  }
  if (!businessModules.value.length) {
    return [home, ...authStore.menus.filter(isVisibleMenu).map(mapMenuToOption)]
  }
  const currentModule = businessModules.value.find(module => module.code === activeModule.value)
    || businessModules.value[0]
  return [home, ...(currentModule?.children || []).filter(isVisibleMenu).map(mapMenuToOption)]
})

const searchMenuOptions = computed<MenuOption[]>(() => [
  { label: '首页', key: '/dashboard', icon: renderIcon({ icon: 'material-symbols:home-outline' }) },
  ...authStore.menus.filter(isVisibleMenu).map(mapMenuToOption),
])

const dropdownOptions = [
  { label: '个人信息', key: 'profile' },
  { label: '切换租户', key: 'tenant' },
  { label: '退出登录', key: 'logout' },
]

const isKnownRoutePath = (path: string) => {
  const matched = router.resolve(path).matched
  return matched.length > 0 && !matched.some(record => record.path.includes(':pathMatch'))
}

function handleMenuSelect(key: string | number, item: MenuOption) {
  const path = String(key)
  if (!path || item.children?.length) return
  if (!path.startsWith('/') || !isKnownRoutePath(path)) return message.error(`菜单路径未注册: ${path}`)
  if (!authStore.canAccessMenuPath(path)) return message.error('没有权限访问该菜单')
  router.push(path).catch(error => message.error(`页面跳转失败: ${error.message}`))
}

function handleModuleSelect(key: string) {
  const selected = businessModules.value.find(module => module.code === key)
  if (!selected) return
  activeModule.value = key
  if (findModuleForPath([selected], route.path)) return
  const path = findFirstMenuPath(selected)
  if (path) router.push(path).catch(error => message.error(`页面跳转失败: ${error.message}`))
}

function handleBreadcrumbClick(path?: string) {
  if (path && path !== route.path && isKnownRoutePath(path)) router.push(path).catch(() => undefined)
}

function startProfileEdit() {
  profileForm.name = user.value?.name || ''
  profileForm.email = user.value?.email || ''
  profileEditing.value = true
  profileFormRef.value?.restoreValidation()
}

function cancelProfileEdit() { profileEditing.value = false }

watch(profileDialogVisible, visible => { if (!visible) profileEditing.value = false })

watch(
  [() => route.path, businessModules],
  ([path, modules]) => {
    const routeModule = findModuleForPath(modules, path)
    if (routeModule) {
      activeModule.value = routeModule.code
      return
    }
    if (!modules.some(module => module.code === activeModule.value)) {
      activeModule.value = modules[0]?.code || ''
    }
  },
  { immediate: true },
)

async function saveProfile() {
  if (!profileFormRef.value) return
  try {
    await profileFormRef.value.validate()
    profileSubmitting.value = true
    await updateCurrentUser({
      name: profileForm.name.trim(),
      ...(profileForm.email.trim() ? { email: profileForm.email.trim() } : {}),
    })
    await authStore.fetchUser()
    profileEditing.value = false
    message.success('个人信息已更新')
  } catch (error) {
    if (!Array.isArray(error)) message.error((error as { message?: string }).message || '个人信息更新失败')
  } finally {
    profileSubmitting.value = false
  }
}

function logout() {
  tabStore.clearWorkspace('tenant')
  authStore.logout()
}

function handleSelect(key: string) {
  if (key === 'profile') profileDialogVisible.value = true
  if (key === 'tenant') {
    tenantForm.tenantId = getTenantId()
    tenantDialogVisible.value = true
  }
  if (key === 'logout') logout()
}

function handleTenantSwitch() {
  const tenantId = normalizeTenantId(tenantForm.tenantId)
  if (!tenantId) return message.error('租户 ID 必须是正整数')
  if (tenantId === getTenantId()) {
    tenantDialogVisible.value = false
    return
  }
  setTenantId(tenantId)
  tenantDialogVisible.value = false
  message.success('租户已切换，请重新登录')
  logout()
}
</script>
