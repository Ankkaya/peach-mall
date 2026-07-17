<template>
  <PageContainer class="system-logs-view">
    <n-card class="system-logs-view__tabs bg-container transition-theme" :bordered="false">
      <n-tabs v-model:value="activeTab" type="line" animated>
        <n-tab-pane name="operation" tab="操作审计日志">
          <BaseTable :result="operationTable" :query-fields="operationQueryFields" />
        </n-tab-pane>
        <n-tab-pane name="login" tab="登录安全日志">
          <BaseTable :result="loginTable" :query-fields="loginQueryFields" />
        </n-tab-pane>
      </n-tabs>
    </n-card>
  </PageContainer>
</template>

<script setup lang="ts">
import { h, ref } from 'vue'
import type { DataTableColumns, DataTableRowData } from 'naive-ui'
import { NButton, NTag, useDialog } from 'naive-ui'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { useTable } from '@/composables/table/useTable'
import { getLoginLogs, getOperationLogs, type LoginLog, type OperationLog } from '@/api/system-logs'
import type { TableQueryField } from '@/types/table'
import { createIndexColumn } from '@/utils/table'

type OperationQuery = { module: string; method?: string; path: string; statusCode?: number; action?: string; userId?: number }
type LoginQuery = { type?: string; userId?: number; success?: string }

const dialog = useDialog()
const activeTab = ref('operation')
const actionOptions = [
  { label: '创建', value: 'CREATE' }, { label: '更新', value: 'UPDATE' }, { label: '删除', value: 'DELETE' },
  { label: '登录', value: 'LOGIN' }, { label: '登出', value: 'LOGOUT' }, { label: '导出', value: 'EXPORT' },
  { label: '导入', value: 'IMPORT' }, { label: '其他', value: 'OTHER' },
]
const methodOptions = ['POST', 'PUT', 'PATCH', 'DELETE'].map(value => ({ label: value, value }))
const loginTypeOptions = [
  { label: '登录', value: 'LOGIN' }, { label: '登出', value: 'LOGOUT' },
  { label: '刷新', value: 'REFRESH' }, { label: '注册', value: 'REGISTER' },
]
const successOptions = [{ label: '成功', value: 'true' }, { label: '失败', value: 'false' }]
const operationQueryFields: TableQueryField<OperationQuery>[] = [
  { key: 'module', label: '模块', placeholder: '请输入模块' },
  { key: 'method', label: '方法', type: 'select', options: methodOptions },
  { key: 'path', label: '路径', placeholder: '请输入路径' },
  { key: 'statusCode', label: '状态码', type: 'number' },
  { key: 'action', label: '动作', type: 'select', options: actionOptions },
  { key: 'userId', label: '用户ID', type: 'number' },
]
const loginQueryFields: TableQueryField<LoginQuery>[] = [
  { key: 'type', label: '类型', type: 'select', options: loginTypeOptions },
  { key: 'userId', label: '用户ID', type: 'number' },
  { key: 'success', label: '结果', type: 'select', options: successOptions },
]

const formatDateTime = (value?: string | null) => value
  ? new Date(value).toLocaleString('zh-CN', { hour12: false })
  : '-'
let operationTable: ReturnType<typeof useTable<OperationLog, OperationQuery>>
const operationColumns: DataTableColumns<OperationLog> = [
  createIndexColumn<OperationLog>(() => (operationTable.pagination.page - 1) * operationTable.pagination.pageSize),
  { title: '用户', key: 'username', width: 120 }, { title: '模块', key: 'module', width: 120 },
  { title: '方法', key: 'method', width: 90, render: row => row.method || '-' },
  { title: '动作', key: 'action', width: 100, render: (row: DataTableRowData) => h(NTag, { type: 'info', size: 'small' }, { default: () => actionOptions.find(item => item.value === row.action)?.label || row.action }) },
  { title: '状态', key: 'statusCode', width: 90, render: (row: DataTableRowData) => row.statusCode ? h(NTag, { type: Number(row.statusCode) >= 400 ? 'error' : 'success', size: 'small' }, { default: () => row.statusCode }) : '-' },
  { title: '路径', key: 'path', width: 220, ellipsis: { tooltip: true }, render: row => row.path || '-' },
  { title: '目标ID', key: 'targetId', width: 120, ellipsis: { tooltip: true }, render: row => row.targetId || '-' },
  { title: '描述', key: 'description', ellipsis: { tooltip: true }, render: row => row.description || '-' },
  { title: 'IP', key: 'ip', width: 140, render: row => row.ip || '-' },
  { title: '耗时(ms)', key: 'duration', width: 100, render: row => row.duration ?? '-' },
  { title: '时间', key: 'createdAt', width: 180, render: row => formatDateTime(row.createdAt) },
  { title: '详情', key: 'actions', width: 80, render: row => h(NButton, { text: true, type: 'primary', size: 'small', onClick: () => showDetail(row) }, { default: () => '详情' }) },
]
operationTable = useTable<OperationLog, OperationQuery>({
  key: 'system-operation-logs', initialQuery: { module: '', path: '' }, columns: operationColumns, rowKey: 'id',
  pageSizes: [10, 20, 50], fetch: async query => {
    const result = await getOperationLogs(query)
    return { list: result.list || [], total: result.total || 0, page: result.page || query.page || 1, pageSize: result.pageSize || query.pageSize || 10 }
  },
})

let loginTable: ReturnType<typeof useTable<LoginLog, LoginQuery>>
const loginColumns: DataTableColumns<LoginLog> = [
  createIndexColumn<LoginLog>(() => (loginTable.pagination.page - 1) * loginTable.pagination.pageSize),
  { title: '用户', key: 'username', width: 120 },
  { title: '类型', key: 'type', width: 120, render: (row: DataTableRowData) => h(NTag, { type: 'info', size: 'small' }, { default: () => loginTypeOptions.find(item => item.value === row.type)?.label || row.type }) },
  { title: '结果', key: 'success', width: 100, render: (row: DataTableRowData) => h(NTag, { type: row.success ? 'success' : 'error', size: 'small' }, { default: () => row.success ? '成功' : '失败' }) },
  { title: 'IP', key: 'ip', width: 140, render: row => row.ip || '-' },
  { title: '消息', key: 'message', ellipsis: { tooltip: true }, render: row => row.message || '-' },
  { title: 'User-Agent', key: 'userAgent', ellipsis: { tooltip: true }, render: row => row.userAgent || '-' },
  { title: '时间', key: 'createdAt', width: 180, render: row => formatDateTime(row.createdAt) },
]
loginTable = useTable<LoginLog, LoginQuery>({
  key: 'system-login-logs', initialQuery: {}, columns: loginColumns, rowKey: 'id', pageSizes: [10, 20, 50],
  fetch: async query => {
    const { success, ...rest } = query
    const result = await getLoginLogs({ ...rest, ...(success !== undefined ? { success: success === 'true' } : {}) })
    return { list: result.list || [], total: result.total || 0, page: result.page || query.page || 1, pageSize: result.pageSize || query.pageSize || 10 }
  },
})

function parseJsonText(value?: string | null) { if (!value) return null; try { return JSON.parse(value) } catch { return value } }
function showDetail(row: OperationLog) {
  const detail = JSON.stringify({ method: row.method, path: row.path, statusCode: row.statusCode, requestBody: parseJsonText(row.requestBody), oldValue: row.oldValue, newValue: row.newValue, response: parseJsonText(row.response), error: parseJsonText(row.error) }, null, 2)
  dialog.info({ title: '操作详情', content: () => h('pre', { class: 'max-h-[520px] overflow-auto whitespace-pre-wrap break-words rounded bg-gray-50 p-3 text-xs dark:bg-gray-900' }, detail), positiveText: '关闭' })
}
</script>

<style scoped lang="scss">
.system-logs-view {
  &__tabs {
    :deep(.n-tabs-nav) { @apply justify-start; }
    :deep(.n-tabs-tab) { @apply flex-none px-4 pb-3; }
    :deep(.n-tabs-pad) { @apply pt-4; }
    :deep(.base-table-main) { box-shadow: none; }
  }
}
</style>
