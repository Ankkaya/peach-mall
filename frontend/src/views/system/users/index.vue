<template>
  <PageContainer class="system-users-view">
    <BaseTable
      :mode="mode"
      :query="query"
      :data="data"
      :loading="loading"
      :error="error"
      :columns="columns"
      :column-options="columnOptions"
      :checked-column-keys="checkedColumnKeys"
      :table-scroll-x="tableScrollX"
      :selected-row-keys="selectedRowKeys"
      :pagination="pagination"
      :row-key="rowKey"
      :get-data="getData"
      :get-data-by-page="getDataByPage"
      :reset-search="resetSearch"
      :set-page="setPage"
      :set-page-size="setPageSize"
      :set-query-value="setQueryValue"
      :set-selected-row-keys="setSelectedRowKeys"
      :set-checked-column-keys="setCheckedColumnKeys"
      :reset-column-settings="resetColumnSettings"
      :reload-after-delete="reloadAfterDelete"
      :query-fields="queryFields"
      show-create
      create-label="新增用户"
      create-permission="system:user:create"
      export-permission="system:user:export"
      batch-delete-permission="system:user:batch-delete"
      :batch-delete-loading="batchDeleteLoading"
      @create="openCreate"
      @export="handleExport"
      @batch-delete="handleBatchDelete"
    />

    <UserOperateModal
      v-model:show="operateVisible"
      :operate-type="operateType"
      :editing-data="editingData"
      @submitted="handleOperateSubmitted"
    />
    <UserRoleModal v-model:show="roleVisible" :user="activeUser" @submitted="getData" />
    <UserPasswordModal v-model:show="passwordVisible" :user="activeUser" />
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, h, onMounted, ref, type VNode } from 'vue'
import type { DataTableColumns } from 'naive-ui'
import { NAvatar, NButton, NImage, NSpace, NTag, useDialog, useMessage } from 'naive-ui'
import dayjs from 'dayjs'
import { batchDeleteUsers, deleteUser, getUsers } from '@/api/user'
import { getRoles } from '@/api/roles'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { useTable } from '@/composables/table/useTable'
import { useTableOperate, type TableOperateType } from '@/composables/table/useTableOperate'
import { useAuthStore } from '@/store'
import type { User } from '@/types'
import type { TableQueryField } from '@/types/table'
import { exportExcel } from '@/utils/export'
import { resolveFileUrl } from '@/utils/file-url'
import { autoFitTableColumns, createActionColumn, createIndexColumn } from '@/utils/table'
import UserOperateModal from './modules/UserOperateModal.vue'
import UserPasswordModal from './modules/UserPasswordModal.vue'
import UserRoleModal from './modules/UserRoleModal.vue'

const message = useMessage()
const dialog = useDialog()
const authStore = useAuthStore()
const {
  visible: operateVisible,
  operateType,
  editingData,
  openCreate,
  openEdit,
} = useTableOperate<User>()
const activeUser = ref<User | null>(null)
const roleVisible = ref(false)
const passwordVisible = ref(false)
const batchDeleteLoading = ref(false)
const roleOptions = ref<Array<{ label: string; value: number }>>([])
type UserQuery = { keyword: string; isEnabled: boolean | null; roleId: number | null }
const queryFields = computed<TableQueryField<UserQuery>[]>(() => [
  { key: 'keyword', label: '关键词', type: 'input', placeholder: '用户名 / 姓名 / 邮箱' },
  {
    key: 'isEnabled', label: '账号状态', type: 'select', placeholder: '全部状态',
    options: [{ label: '启用', value: true }, { label: '停用', value: false }],
  },
  { key: 'roleId', label: '角色', type: 'select', placeholder: '全部角色', options: roleOptions.value },
])

const formatDate = (date: string) => dayjs(date).format('YYYY-MM-DD HH:mm:ss')

const createColumns = (): DataTableColumns<User> => autoFitTableColumns([
  { type: 'selection', width: 48, fixed: 'left', disabled: row => row.isTenantOwner },
  createIndexColumn<User>(() => (pagination.page - 1) * pagination.pageSize),
  {
    title: '头像',
    key: 'avatarUrl',
    render: row => row.avatarUrl
      ? h(NImage, {
          src: resolveFileUrl(row.avatarUrl), alt: row.name || row.username, width: 36, height: 36,
          objectFit: 'cover', previewDisabled: true, imgProps: { class: 'user-table-avatar' },
        })
      : h(NAvatar, { round: true, size: 36 }, { default: () => row.name?.slice(0, 1) || row.username.slice(0, 1) || 'U' }),
  },
  {
    title: '用户名',
    key: 'username',
    render: row => h(NSpace, { align: 'center', wrap: false }, {
      default: () => [
        row.username,
        ...(row.isTenantOwner
          ? [h(NTag, { type: 'warning', size: 'small' }, { default: () => '租户所有者' })]
          : []),
      ],
    }),
  },
  { title: '邮箱', key: 'email', render: row => row.email || '-' },
  { title: '姓名', key: 'name', render: row => row.name || '-' },
  {
    title: '角色',
    key: 'roles',
    render: row => row.roles?.length
      ? h(NSpace, { size: 4 }, { default: () => row.roles!.map(role => h(NTag, { size: 'small' }, { default: () => role.name })) })
      : '-',
  },
  {
    title: '状态',
    key: 'isEnabled',
    render: row => h(NTag, { type: row.isEnabled ? 'success' : 'error', size: 'small' }, {
      default: () => row.isEnabled ? '启用' : '停用',
    }),
  },
  { title: '创建时间', key: 'createdAt', render: row => formatDate(row.createdAt) },
  createActionColumn<User>({
    title: '操作',
    key: 'actions',
    render: row => {
      const actions: VNode[] = []
      if (authStore.hasPermission('system:user:assign-roles') && !row.isTenantOwner) {
        actions.push(h(NButton, { text: true, type: 'primary', onClick: () => openRole(row) }, { default: () => '分配角色' }))
      }
      if (authStore.hasPermission('system:user:update')) {
        actions.push(h(NButton, { text: true, type: 'warning', onClick: () => openPassword(row) }, { default: () => '重置密码' }))
        actions.push(h(NButton, { text: true, type: 'primary', onClick: () => openEdit(row) }, { default: () => '编辑' }))
      }
      if (authStore.hasPermission('system:user:delete') && !row.isTenantOwner) {
        actions.push(h(NButton, { text: true, type: 'error', onClick: () => handleDelete(row) }, { default: () => '删除' }))
      }
      return actions.length ? h(NSpace, null, { default: () => actions }) : '-'
    },
  }, 4),
])

const {
  mode,
  query,
  data,
  loading,
  error,
  columns,
  columnOptions,
  checkedColumnKeys,
  tableScrollX,
  selectedRowKeys,
  pagination,
  rowKey,
  getData,
  getDataByPage,
  resetSearch,
  setPage,
  setPageSize,
  setQueryValue,
  setSelectedRowKeys,
  setCheckedColumnKeys,
  resetColumnSettings,
  reloadAfterDelete,
} = useTable<User, UserQuery>({
  key: 'system-users',
  mode: 'paged',
  initialQuery: { keyword: '', isEnabled: null, roleId: null },
  columns: createColumns,
  rowKey: 'id',
  pageSizes: [10, 20, 50, 100],
  fetch: async query => {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 10
    const result = await getUsers({
      page,
      pageSize,
      keyword: query.keyword || undefined,
      isEnabled: query.isEnabled ?? undefined,
      roleId: query.roleId ?? undefined,
    })
    return { list: result.items, total: result.total, page: result.page ?? page, pageSize: result.pageSize ?? pageSize }
  },
  onError: () => message.error('获取用户列表失败'),
})

onMounted(async () => {
  if (!authStore.hasPermission('system:role:view')) return
  try {
    const roles = await getRoles()
    roleOptions.value = roles.map(role => ({ label: role.name, value: role.id }))
  } catch {
    roleOptions.value = []
  }
})

function openRole(user: User) {
  if (user.isTenantOwner) {
    message.warning('租户所有者禁止重新分配角色')
    return
  }
  activeUser.value = user
  roleVisible.value = true
}

function openPassword(user: User) {
  activeUser.value = user
  passwordVisible.value = true
}

async function handleOperateSubmitted(type: TableOperateType) {
  type === 'create' ? await getDataByPage() : await getData()
}

async function handleExport() {
  await exportExcel('用户管理', data.value, [
    { title: 'ID', value: 'id' },
    { title: '用户名', value: 'username' },
    { title: '邮箱', value: row => row.email || '' },
    { title: '姓名', value: row => row.name || '' },
    { title: '创建时间', value: row => formatDate(row.createdAt) },
  ])
}

function handleBatchDelete() {
  const ids = selectedRowKeys.value.map(Number)
  if (!ids.length) return message.warning('请先选择要删除的用户')
  dialog.warning({
    title: '提示', content: `确定要删除选中的 ${ids.length} 个用户吗?`, positiveText: '确定', negativeText: '取消',
    onPositiveClick: async () => {
      batchDeleteLoading.value = true
      try {
        await batchDeleteUsers(ids)
        message.success('批量删除成功')
        await reloadAfterDelete(ids.length)
      } catch (error) {
        message.error((error as { message?: string }).message || '批量删除失败')
      } finally {
        batchDeleteLoading.value = false
      }
    },
  })
}

function handleDelete(user: User) {
  dialog.warning({
    title: '提示', content: '确定要删除该用户吗?', positiveText: '确定', negativeText: '取消',
    onPositiveClick: async () => {
      try {
        await deleteUser(user.id)
        message.success('删除成功')
        await reloadAfterDelete()
      } catch (error) {
        message.error((error as { message?: string }).message || '删除失败')
      }
    },
  })
}
</script>

<style scoped lang="scss">
.system-users-view {
  :deep(.user-table-avatar) {
    @apply block h-9 w-9 rounded-full object-cover;
  }
}
</style>
