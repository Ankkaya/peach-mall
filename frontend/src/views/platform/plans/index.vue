<template>
  <PageContainer class="platform-plans-view">
    <BaseTable :result="table" :query-fields="queryFields" show-create create-label="新增套餐" create-permission="platform:plan:create" :permission-checker="authStore.hasPermission" @create="openCreate" />
    <PlanOperateModal v-model:show="operateVisible" :operate-type="operateType" :editing-data="editingData" @submitted="handleSubmitted" />
  </PageContainer>
</template>
<script setup lang="ts">
import { h, ref, type VNode } from 'vue'
import type { DataTableColumns } from 'naive-ui'
import { NButton, NSpace, NSwitch, useDialog, useMessage } from 'naive-ui'
import dayjs from 'dayjs'
import { deletePlatformPlan, getPlatformMenus, getPlatformPlans, updatePlatformPlan } from '@/api/platform-saas'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { useTable } from '@/composables/table/useTable'
import { useTableOperate, type TableOperateType } from '@/composables/table/useTableOperate'
import { usePlatformAuthStore } from '@/store'
import type { Menu, SaasPlan } from '@/types'
import type { TableQueryField } from '@/types/table'
import { autoFitTableColumns, createActionColumn, createDefaultHiddenColumn, createIndexColumn } from '@/utils/table'
import PlanOperateModal from './modules/PlanOperateModal.vue'

const authStore = usePlatformAuthStore()
const message = useMessage()
const dialog = useDialog()
const statusUpdatingId = ref<number>()
const menuCatalog = ref<Menu[]>([])
const { visible: operateVisible, operateType, editingData, openCreate, openEdit } = useTableOperate<SaasPlan>()
const formatLimit = (value?: number | null, unit = '') => value == null ? '不限' : `${value}${unit}`

interface PlanQuery {
  [key: string]: unknown
  keyword: string
  isEnabled?: boolean
}
const queryFields: TableQueryField<PlanQuery>[] = [
  { key: 'keyword', label: '套餐', placeholder: '请输入套餐名称或编码' },
  { key: 'isEnabled', label: '状态', type: 'select', options: [
    { label: '启用', value: true },
    { label: '停用', value: false },
  ] },
]
const columns: DataTableColumns<SaasPlan> = autoFitTableColumns([
  createIndexColumn<SaasPlan>(),
  { title: '名称', key: 'name' },
  { title: '套餐编码', key: 'code' },
  { title: '状态', key: 'isEnabled', render: row => h(NSwitch, {
    value: row.isEnabled,
    loading: statusUpdatingId.value === row.id,
    disabled: !authStore.hasPermission('platform:plan:update') || statusUpdatingId.value !== undefined,
    'onUpdate:value': value => void updatePlanStatus(row, value),
  }, { checked: () => '启用', unchecked: () => '停用' }) },
  { title: '价格', key: 'priceCents', render: row => `¥${(row.priceCents / 100).toFixed(2)}` },
  { title: '用户上限', key: 'userLimit', render: row => formatLimit(row.userLimit, '人') },
  { title: '存储上限', key: 'storageLimitMb', render: row => formatLimit(row.storageLimitMb, 'MB') },
  { title: '功能范围', key: 'menuIds', render: row => formatPlanFunctions(row) },
  { title: '订阅天数', key: 'durationDays', render: row => formatLimit(row.durationDays, '天') },
  createDefaultHiddenColumn({ title: '创建时间', key: 'createdAt', render: row => row.createdAt ? dayjs(row.createdAt).format('YYYY-MM-DD HH:mm:ss') : '-' }),
  createActionColumn<SaasPlan>({ title: '操作', key: 'actions', render: row => {
    const actions: VNode[] = []
    if (authStore.hasPermission('platform:plan:update')) actions.push(h(NButton, { text: true, type: 'primary', onClick: () => openEdit(row) }, { default: () => '编辑' }))
    if (authStore.hasPermission('platform:plan:delete')) actions.push(h(NButton, { text: true, type: 'error', onClick: () => handleDelete(row) }, { default: () => '删除' }))
    return actions.length ? h(NSpace, null, { default: () => actions }) : '-'
  } }, 2),
])
const table = useTable<SaasPlan, PlanQuery>({
  key: 'platform-plans', mode: 'list', initialQuery: { keyword: '' },
  fetch: async (query) => {
    const [rows, menus] = await Promise.all([getPlatformPlans(), getPlatformMenus('tree')])
    menuCatalog.value = menus
    const keyword = query.keyword?.trim().toLocaleLowerCase()
    return rows.filter(row => (
      (!keyword || [row.name, row.code].some(value => value.toLocaleLowerCase().includes(keyword)))
      && (query.isEnabled === undefined || row.isEnabled === query.isEnabled)
    ))
  },
  columns, rowKey: 'id', onError: () => message.error('获取套餐列表失败'),
})
function formatPlanFunctions(row: SaasPlan) {
  const selected = new Set(row.menuIds || [])
  const flatMenus = flattenMenus(menuCatalog.value)
  const moduleCount = flatMenus.filter(menu => menu.code.startsWith('module:') && selected.has(menu.id)).length
  const featureCount = flatMenus.filter(menu => menu.type !== 'button' && !menu.code.startsWith('module:') && selected.has(menu.id)).length
  return `${moduleCount} 模块 / ${featureCount} 功能`
}
function flattenMenus(menus: Menu[]): Menu[] { return menus.flatMap(menu => [menu, ...flattenMenus(menu.children || [])]) }
async function updatePlanStatus(row: SaasPlan, isEnabled: boolean) {
  if (statusUpdatingId.value !== undefined) return
  statusUpdatingId.value = row.id
  try { await updatePlatformPlan(row.id, { isEnabled }); message.success(isEnabled ? '套餐已启用' : '套餐已停用'); await table.getData() }
  catch (error) { message.error((error as { message?: string }).message || '更新套餐状态失败') }
  finally { statusUpdatingId.value = undefined }
}
async function handleSubmitted(type: TableOperateType) { type === 'create' ? await table.getDataByPage() : await table.getData() }
function handleDelete(row: SaasPlan) { dialog.warning({ title: '删除套餐', content: `确定删除套餐「${row.name}」吗？`, positiveText: '删除', negativeText: '取消', onPositiveClick: async () => { try { await deletePlatformPlan(row.id); await table.reloadAfterDelete(); message.success('套餐已删除') } catch (error) { message.error((error as { message?: string }).message || '删除套餐失败') } } }) }
</script>
<style scoped lang="scss">.platform-plans-view{@apply min-w-0;}</style>
