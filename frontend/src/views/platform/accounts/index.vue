<template>
  <PageContainer class="platform-accounts-view">
    <BaseTable :result="table" :query-fields="queryFields" show-create create-label="新增平台账号" create-permission="platform:account:create" :permission-checker="authStore.hasPermission" @create="openCreate" />
    <PlatformAccountModal v-model:show="operateVisible" :operate-type="operateType" :editing-data="editingData" @submitted="handleSubmitted" />
    <PlatformAccountPasswordModal v-model:show="passwordVisible" :account="activeAccount" />
  </PageContainer>
</template>
<script setup lang="ts">
import { computed, h, ref, type VNode } from 'vue'
import type { DataTableColumns } from 'naive-ui'
import { NButton, NSpace, NSwitch, NTag, useDialog, useMessage } from 'naive-ui'
import dayjs from 'dayjs'
import { deletePlatformAccount, getPlatformAccounts, updatePlatformAccount } from '@/api/platform-accounts'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { useTable } from '@/composables/table/useTable'
import { useTableOperate, type TableOperateType } from '@/composables/table/useTableOperate'
import { usePlatformAuthStore } from '@/store'
import type { PlatformUser } from '@/types'
import type { TableQueryField } from '@/types/table'
import { autoFitTableColumns, createActionColumn, createDefaultHiddenColumn, createIndexColumn } from '@/utils/table'
import PlatformAccountModal from './modules/PlatformAccountModal.vue'
import PlatformAccountPasswordModal from './modules/PlatformAccountPasswordModal.vue'

const authStore = usePlatformAuthStore()
const message = useMessage()
const dialog = useDialog()
const passwordVisible = ref(false)
const activeAccount = ref<PlatformUser | null>(null)
const statusUpdatingId = ref<number>()
const { visible: operateVisible, operateType, editingData, openCreate, openEdit } = useTableOperate<PlatformUser>()
const canGrantSuperAdmin = computed(() => authStore.user?.isSuperAdmin === true)
const canManageTarget = (row: PlatformUser) => canGrantSuperAdmin.value || !row.isSuperAdmin

interface AccountQuery {
  [key: string]: unknown
  keyword: string
  isSuperAdmin?: boolean
  isEnabled?: boolean
}

const queryFields: TableQueryField<AccountQuery>[] = [
  { key: 'keyword', label: '账号', placeholder: '请输入用户名、姓名或邮箱' },
  { key: 'isSuperAdmin', label: '账号类型', type: 'select', options: [
    { label: '超级管理员', value: true },
    { label: '平台运营员', value: false },
  ] },
  { key: 'isEnabled', label: '状态', type: 'select', options: [
    { label: '启用', value: true },
    { label: '停用', value: false },
  ] },
]

const columns: DataTableColumns<PlatformUser> = autoFitTableColumns([
  createIndexColumn<PlatformUser>(),
  { title: '用户名', key: 'username' },
  { title: '姓名', key: 'name', render: row => row.name || '-' },
  { title: '邮箱', key: 'email', render: row => row.email || '-' },
  { title: '账号类型', key: 'isSuperAdmin', render: row => h(NTag, { type: row.isSuperAdmin ? 'warning' : 'info', bordered: false }, { default: () => row.isSuperAdmin ? '超级管理员' : '平台运营员' }) },
  {
    title: '状态', key: 'isEnabled', render: row => h(NSwitch, {
      value: row.isEnabled,
      loading: statusUpdatingId.value === row.id,
      disabled: !canManageTarget(row) || !authStore.hasPermission('platform:account:update') || row.id === authStore.user?.id || statusUpdatingId.value !== undefined,
      'onUpdate:value': value => void updateAccountStatus(row, value),
    }, { checked: () => '启用', unchecked: () => '停用' }),
  },
  { title: '权限数', key: 'permissions', render: row => row.isSuperAdmin ? '全部' : `${row.permissions.length} 项` },
  createDefaultHiddenColumn({ title: '创建时间', key: 'createdAt', render: row => row.createdAt ? dayjs(row.createdAt).format('YYYY-MM-DD HH:mm:ss') : '-' }),
  createActionColumn<PlatformUser>({ title: '操作', key: 'actions', render: row => {
    const actions: VNode[] = []
    if (canManageTarget(row) && authStore.hasPermission('platform:account:update')) actions.push(h(NButton, { text: true, type: 'primary', onClick: () => openEdit(row) }, { default: () => '编辑' }))
    if (canManageTarget(row) && authStore.hasPermission('platform:account:reset-password')) actions.push(h(NButton, { text: true, type: 'warning', onClick: () => { activeAccount.value = row; passwordVisible.value = true } }, { default: () => '重置密码' }))
    if (canManageTarget(row) && authStore.hasPermission('platform:account:delete')) actions.push(h(NButton, { text: true, type: 'error', onClick: () => removeAccount(row) }, { default: () => '删除' }))
    return actions.length ? h(NSpace, null, { default: () => actions }) : '-'
  } }, 3),
])

const table = useTable<PlatformUser, AccountQuery>({
  key: 'platform-accounts',
  mode: 'list',
  initialQuery: { keyword: '' },
  fetch: async (query) => {
    const rows = await getPlatformAccounts()
    const keyword = query.keyword?.trim().toLocaleLowerCase()
    return rows.filter(row => (
      (!keyword || [row.username, row.name, row.email].some(value => value?.toLocaleLowerCase().includes(keyword)))
      && (query.isSuperAdmin === undefined || row.isSuperAdmin === query.isSuperAdmin)
      && (query.isEnabled === undefined || row.isEnabled === query.isEnabled)
    ))
  },
  columns,
  rowKey: 'id',
  onError: error => message.error((error as { message?: string }).message || '获取平台账号失败'),
})
async function updateAccountStatus(row: PlatformUser, isEnabled: boolean) {
  if (statusUpdatingId.value !== undefined) return
  statusUpdatingId.value = row.id
  try { await updatePlatformAccount(row.id, { isEnabled }); message.success(isEnabled ? '账号已启用' : '账号已停用'); await table.getData() }
  catch (error) { message.error((error as { message?: string }).message || '更新账号状态失败') }
  finally { statusUpdatingId.value = undefined }
}
async function handleSubmitted(type: TableOperateType) { type === 'create' ? await table.getDataByPage() : await table.getData() }
function removeAccount(row: PlatformUser) { dialog.warning({ title: '删除平台账号', content: `确定删除「${row.username}」吗？`, positiveText: '删除', negativeText: '取消', onPositiveClick: async () => { try { await deletePlatformAccount(row.id); await table.reloadAfterDelete(); message.success('平台账号已删除') } catch (error) { message.error((error as { message?: string }).message || '删除平台账号失败') } } }) }
</script>
<style scoped lang="scss">.platform-accounts-view{@apply min-w-0;}</style>
