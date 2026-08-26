<template>
  <PageContainer class="system-roles-view">
    <BaseTable
      :result="table"
      show-create
      create-label="新增角色"
      create-permission="system:role:create"
      export-permission="system:role:export"
      batch-delete-permission="system:role:batch-delete"
      :batch-delete-loading="batchDeleteLoading"
      @create="openCreate"
      @export="handleExport"
      @batch-delete="handleBatchDelete"
    />
    <RoleOperateModal
      v-model:show="operateVisible"
      :operate-type="operateType"
      :editing-data="editingData"
      @submitted="handleOperateSubmitted"
    />
    <RolePermissionDrawer v-model:show="permissionVisible" :role="activeRole" @submitted="getData" />
  </PageContainer>
</template>

<script setup lang="ts">
import { h, ref, type VNode } from 'vue'
import type { DataTableColumns } from 'naive-ui'
import { NButton, NSpace, useDialog, useMessage } from 'naive-ui'
import dayjs from 'dayjs'
import { batchDeleteRoles, deleteRole, getRoles } from '@/api/roles'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { useTable } from '@/composables/table/useTable'
import { useTableOperate, type TableOperateType } from '@/composables/table/useTableOperate'
import { useAuthStore } from '@/store'
import type { Role } from '@/types'
import { exportExcel } from '@/utils/export'
import { autoFitTableColumns, createActionColumn, createIndexColumn } from '@/utils/table'
import RoleOperateModal from './modules/RoleOperateModal.vue'
import RolePermissionDrawer from './modules/RolePermissionDrawer.vue'

const message = useMessage()
const dialog = useDialog()
const authStore = useAuthStore()
const batchDeleteLoading = ref(false)
const permissionVisible = ref(false)
const activeRole = ref<Role | null>(null)
const { visible: operateVisible, operateType, editingData, openCreate, openEdit } = useTableOperate<Role>()
const formatDate = (date: string) => dayjs(date).format('YYYY-MM-DD HH:mm:ss')

const columns: DataTableColumns<Role> = autoFitTableColumns([
  { type: 'selection', width: 48, fixed: 'left' },
  createIndexColumn<Role>(),
  { title: '角色名称', key: 'name' },
  { title: '角色编码', key: 'code' },
  { title: '描述', key: 'description', render: row => row.description || '-' },
  { title: '创建时间', key: 'createdAt', render: row => formatDate(row.createdAt) },
  createActionColumn<Role>({
    title: '操作', key: 'actions', render: row => {
      const actions: VNode[] = []
      if (authStore.hasPermission('system:role:assign-menus')) actions.push(h(NButton, { text: true, type: 'primary', onClick: () => openPermission(row) }, { default: () => '分配权限' }))
      if (authStore.hasPermission('system:role:update')) actions.push(h(NButton, { text: true, type: 'primary', onClick: () => openEdit(row) }, { default: () => '编辑' }))
      if (authStore.hasPermission('system:role:delete')) actions.push(h(NButton, { text: true, type: 'error', onClick: () => handleDelete(row) }, { default: () => '删除' }))
      return actions.length ? h(NSpace, null, { default: () => actions }) : '-'
    },
  }, 3),
])

const table = useTable<Role, Record<string, never>>({
  key: 'system-roles', mode: 'list', initialQuery: {}, columns, rowKey: 'id', fetch: getRoles,
  onError: () => message.error('获取角色列表失败'),
})
const { data, selectedRowKeys, getData, getDataByPage, reloadAfterDelete } = table

function openPermission(role: Role) { activeRole.value = role; permissionVisible.value = true }
async function handleOperateSubmitted(type: TableOperateType) { type === 'create' ? await getDataByPage() : await getData() }
async function handleExport() {
  await exportExcel('角色管理', data.value, [
    { title: 'ID', value: 'id' }, { title: '角色名称', value: 'name' }, { title: '角色编码', value: 'code' },
    { title: '描述', value: row => row.description || '' }, { title: '创建时间', value: row => formatDate(row.createdAt) },
  ])
}
function handleBatchDelete() {
  const ids = selectedRowKeys.value.map(Number)
  if (!ids.length) return message.warning('请先选择要删除的角色')
  dialog.warning({ title: '提示', content: `确定要删除选中的 ${ids.length} 个角色吗?`, positiveText: '确定', negativeText: '取消', onPositiveClick: async () => {
    batchDeleteLoading.value = true
    try { await batchDeleteRoles(ids); message.success('批量删除成功'); await reloadAfterDelete(ids.length) }
    catch (error) { message.error((error as { message?: string }).message || '批量删除失败') }
    finally { batchDeleteLoading.value = false }
  } })
}
function handleDelete(role: Role) {
  dialog.warning({ title: '提示', content: `确定要删除角色「${role.name}」吗?`, positiveText: '确定', negativeText: '取消', onPositiveClick: async () => {
    try { await deleteRole(role.id); message.success('删除成功'); await reloadAfterDelete() }
    catch (error) { message.error((error as { message?: string }).message || '删除失败') }
  } })
}
</script>

<style scoped lang="scss">
.system-roles-view { @apply min-w-0; }
</style>
