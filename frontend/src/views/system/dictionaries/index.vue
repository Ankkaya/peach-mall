<template>
  <PageContainer class="system-dictionaries-view">
    <div class="system-dictionaries-view__layout">
      <section class="system-dictionaries-view__panel">
        <BaseTable
          :result="typeTable" :query-fields="typeQueryFields" show-create create-label="新增字典"
          create-permission="system:dictionary:create" :data-table-props="{ rowProps: getTypeRowProps }"
          @create="typeOperate.openCreate"
        />
      </section>
      <section class="system-dictionaries-view__panel">
        <BaseTable
          :result="itemTable" :query-fields="itemQueryFields" show-create create-label="新增字典项"
          create-permission="system:dictionary:item:create" :create-disabled="!selectedType"
          @create="itemOperate.openCreate"
        />
      </section>
    </div>
    <DictionaryTypeModal v-model:show="typeOperate.visible.value" :operate-type="typeOperate.operateType.value" :editing-data="typeOperate.editingData.value" @submitted="typeTable.getData" />
    <DictionaryItemModal v-model:show="itemOperate.visible.value" :operate-type="itemOperate.operateType.value" :editing-data="itemOperate.editingData.value" :dictionary-type="selectedType" @submitted="handleItemSubmitted" />
  </PageContainer>
</template>

<script setup lang="ts">
import { h, ref, watch, type VNode } from 'vue'
import type { DataTableColumns } from 'naive-ui'
import { NButton, NSpace, NSwitch, useDialog, useMessage } from 'naive-ui'
import dayjs from 'dayjs'
import { deleteDictionaryItem, deleteDictionaryType, getDictionaryItemsByType, getDictionaryTypes, updateDictionaryItem, updateDictionaryType } from '@/api/dictionaries'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { useTable } from '@/composables/table/useTable'
import { useTableOperate } from '@/composables/table/useTableOperate'
import { useAuthStore } from '@/store'
import type { DictionaryItem, DictionaryType } from '@/types'
import type { TableQueryField } from '@/types/table'
import { autoFitTableColumns, createActionColumn, createIndexColumn } from '@/utils/table'
import DictionaryItemModal from './modules/DictionaryItemModal.vue'
import DictionaryTypeModal from './modules/DictionaryTypeModal.vue'

type DictionaryQuery = { keyword: string; isEnabled?: boolean }
const message = useMessage(); const dialog = useDialog(); const authStore = useAuthStore(); const selectedType = ref<DictionaryType | null>(null)
const typeOperate = useTableOperate<DictionaryType>(); const itemOperate = useTableOperate<DictionaryItem>()
const statusOptions = [{ label: '启用', value: true }, { label: '停用', value: false }]
const typeQueryFields: TableQueryField<DictionaryQuery>[] = [{ key: 'keyword', label: '关键词', placeholder: '名称 / 编码' }, { key: 'isEnabled', label: '状态', type: 'select', options: statusOptions }]
const itemQueryFields: TableQueryField<DictionaryQuery>[] = [{ key: 'keyword', label: '关键词', placeholder: '标签 / 值' }, { key: 'isEnabled', label: '状态', type: 'select', options: statusOptions }]
const formatDate = (date: string) => dayjs(date).format('YYYY-MM-DD HH:mm:ss')
const statusUpdatingKey = ref('')

let typeTable: ReturnType<typeof useTable<DictionaryType, DictionaryQuery>>
const typeColumns: DataTableColumns<DictionaryType> = autoFitTableColumns([
  createIndexColumn<DictionaryType>(() => (typeTable.pagination.page - 1) * typeTable.pagination.pageSize),
  { title: '名称', key: 'name' }, { title: '编码', key: 'code' }, { title: '字典项', key: 'itemCount', align: 'center', render: row => row.itemCount ?? 0 },
  { title: '状态', key: 'isEnabled', align: 'center', render: row => renderStatusSwitch('type', row) }, { title: '排序', key: 'sort', align: 'center' },
  { title: '创建时间', key: 'createdAt', render: row => formatDate(row.createdAt) },
  createActionColumn<DictionaryType>({ title: '操作', key: 'actions', render: row => renderTypeActions(row) }, 2),
])
typeTable = useTable<DictionaryType, DictionaryQuery>({ key: 'system-dictionaries-types', initialQuery: { keyword: '' }, columns: typeColumns, rowKey: 'id', pageSizes: [10, 20, 50], fetch: getDictionaryTypes, onError: error => message.error((error as { message?: string }).message || '获取字典类型失败') })

const itemColumns: DataTableColumns<DictionaryItem> = autoFitTableColumns([
  createIndexColumn<DictionaryItem>(), { title: '标签', key: 'label' }, { title: '值', key: 'value' },
  { title: '颜色', key: 'color', render: row => row.color ? h('div', { class: 'system-dictionaries-view__color' }, [h('span', { class: 'system-dictionaries-view__swatch', style: { backgroundColor: row.color } }), h('span', row.color)]) : '-' },
  { title: '状态', key: 'isEnabled', align: 'center', render: row => renderStatusSwitch('item', row) }, { title: '排序', key: 'sort', align: 'center' },
  { title: '备注', key: 'remark', render: row => row.remark || '-' },
  createActionColumn<DictionaryItem>({ title: '操作', key: 'actions', render: row => renderItemActions(row) }, 2),
])
const itemTable = useTable<DictionaryItem, DictionaryQuery>({ key: 'system-dictionaries-items', mode: 'list', initialQuery: { keyword: '' }, columns: itemColumns, rowKey: 'id', immediate: false, fetch: query => selectedType.value ? getDictionaryItemsByType(selectedType.value.id, query) : Promise.resolve([]), onError: error => message.error((error as { message?: string }).message || '获取字典项失败') })

watch(typeTable.data, async types => { if (!types.length) { selectedType.value = null; itemTable.data.value = []; return }; selectedType.value = types.find(type => type.id === selectedType.value?.id) || types[0]; await itemTable.getData() })
function getTypeRowProps(row: DictionaryType) { return { class: selectedType.value?.id === row.id ? 'selected-type-row' : '', onClick: async () => { selectedType.value = row; await itemTable.getDataByPage() } } }
function renderStatusSwitch(kind: 'type' | 'item', row: DictionaryType | DictionaryItem) {
  const permission = kind === 'type' ? 'system:dictionary:update' : 'system:dictionary:item:update'
  const key = `${kind}:${row.id}`
  return h(NSwitch, {
    value: row.isEnabled,
    loading: statusUpdatingKey.value === key,
    disabled: !authStore.hasPermission(permission) || statusUpdatingKey.value !== '',
    onClick: (event: MouseEvent) => event.stopPropagation(),
    'onUpdate:value': value => void updateStatus(kind, row, value),
  }, { checked: () => '启用', unchecked: () => '停用' })
}
async function updateStatus(kind: 'type' | 'item', row: DictionaryType | DictionaryItem, isEnabled: boolean) {
  if (statusUpdatingKey.value) return
  statusUpdatingKey.value = `${kind}:${row.id}`
  try {
    if (kind === 'type') await updateDictionaryType(row.id, { isEnabled })
    else await updateDictionaryItem(row.id, { isEnabled })
    message.success(isEnabled ? '已启用' : '已停用')
    if (kind === 'type') await typeTable.getData()
    else await itemTable.getData()
  } catch (error) {
    message.error((error as { message?: string }).message || '更新状态失败')
  } finally {
    statusUpdatingKey.value = ''
  }
}
function renderTypeActions(row: DictionaryType) { const actions: VNode[] = []; if (authStore.hasPermission('system:dictionary:update')) actions.push(h(NButton, { text: true, type: 'primary', onClick: (event: MouseEvent) => { event.stopPropagation(); typeOperate.openEdit(row) } }, { default: () => '编辑' })); if (authStore.hasPermission('system:dictionary:delete')) actions.push(h(NButton, { text: true, type: 'error', onClick: (event: MouseEvent) => { event.stopPropagation(); deleteType(row) } }, { default: () => '删除' })); return actions.length ? h(NSpace, null, { default: () => actions }) : '-' }
function renderItemActions(row: DictionaryItem) { const actions: VNode[] = []; if (authStore.hasPermission('system:dictionary:item:update')) actions.push(h(NButton, { text: true, type: 'primary', onClick: () => itemOperate.openEdit(row) }, { default: () => '编辑' })); if (authStore.hasPermission('system:dictionary:item:delete')) actions.push(h(NButton, { text: true, type: 'error', onClick: () => deleteItem(row) }, { default: () => '删除' })); return actions.length ? h(NSpace, null, { default: () => actions }) : '-' }
function deleteType(row: DictionaryType) { dialog.warning({ title: '提示', content: `确定要删除字典类型「${row.name}」吗?`, positiveText: '确定', negativeText: '取消', onPositiveClick: async () => { try { await deleteDictionaryType(row.id); message.success('删除成功'); await typeTable.reloadAfterDelete() } catch (error) { message.error((error as { message?: string }).message || '删除失败') } } }) }
function deleteItem(row: DictionaryItem) { dialog.warning({ title: '提示', content: `确定要删除字典项「${row.label}」吗?`, positiveText: '确定', negativeText: '取消', onPositiveClick: async () => { try { await deleteDictionaryItem(row.id); message.success('删除成功'); await itemTable.getData(); await typeTable.getData() } catch (error) { message.error((error as { message?: string }).message || '删除失败') } } }) }
async function handleItemSubmitted() { await itemTable.getData(); await typeTable.getData() }
</script>

<style scoped lang="scss">
.system-dictionaries-view {
  &__layout { @apply grid grid-cols-1 gap-4 xl:grid-cols-2; }
  &__panel { @apply min-w-0; }
  &__color { @apply flex items-center gap-2; }
  &__swatch { @apply inline-block h-4 w-4 rounded border border-gray-200; }
  :deep(.selected-type-row td) { background: color-mix(in srgb, var(--n-primary-color) 10%, transparent) !important; }
}
</style>
