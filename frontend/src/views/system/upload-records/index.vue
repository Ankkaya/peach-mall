<template>
  <PageContainer class="system-upload-records-view">
    <BaseTable :result="table" :query-fields="queryFields" />
  </PageContainer>
</template>

<script setup lang="ts">
import { h } from 'vue'
import { NButton, NImage, NTag, useMessage } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { getUploadRecords, type UploadRecord } from '@/api/upload-records'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { useTable } from '@/composables/table/useTable'
import type { TableHookResult, TableQueryField } from '@/types/table'
import { createActionColumn, createIndexColumn } from '@/utils/table'

type UploadRecordQuery = {
  module: string
  originalName: string
  refId: string
  status?: string
}

const message = useMessage()
const statusOptions = [
  { label: '正常', value: 'ACTIVE' },
  { label: '已删除', value: 'DELETED' },
]
const moduleOptions = [
  { label: '用户头像', value: 'avatars' },
  { label: '商品图片', value: 'products' },
  { label: '轮播图', value: 'banners' },
  { label: '其他', value: 'others' },
]
const queryFields: TableQueryField<UploadRecordQuery>[] = [
  { key: 'module', label: '模块', type: 'select', options: moduleOptions, placeholder: '全部模块' },
  { key: 'originalName', label: '原始文件名', placeholder: '请输入原始文件名' },
  { key: 'refId', label: '关联ID', placeholder: '请输入关联ID' },
  { key: 'status', label: '状态', type: 'select', options: statusOptions, placeholder: '全部状态' },
]

function formatFileSize(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(2)} KB`
  if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(2)} MB`
  return `${(size / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function formatDateTime(value?: string | null) {
  if (!value) return '-'
  return new Date(value).toLocaleString('zh-CN', { hour12: false })
}

function isImage(mimeType: string) {
  return Boolean(mimeType) && mimeType.startsWith('image/')
}

let table!: TableHookResult<UploadRecord, UploadRecordQuery>
const columns: DataTableColumns<UploadRecord> = [
  createIndexColumn<UploadRecord>(() => (table.pagination.page - 1) * table.pagination.pageSize),
  { title: '用户ID', key: 'userId', width: 80 },
  {
    title: '预览', key: 'url', width: 80,
    render: (row) => row.url && isImage(row.mimeType)
      ? h(NImage, { src: row.url, width: 50, height: 50, objectFit: 'cover', previewSrc: row.url })
      : h(NTag, { type: 'default', size: 'small' }, { default: () => '非图片' }),
  },
  { title: '原始文件名', key: 'originalName', ellipsis: { tooltip: true } },
  { title: 'ObjectKey', key: 'objectKey', ellipsis: { tooltip: true } },
  {
    title: '模块', key: 'module', width: 120,
    render: row => h(NTag, { type: 'info', size: 'small' }, {
      default: () => moduleOptions.find(option => option.value === row.module)?.label || row.module || '-',
    }),
  },
  { title: '关联ID', key: 'refId', width: 120, ellipsis: { tooltip: true }, render: row => row.refId || '-' },
  { title: '关联类型', key: 'refType', width: 120, render: row => row.refType || '-' },
  { title: 'MIME类型', key: 'mimeType', width: 150, render: row => row.mimeType || '-' },
  { title: '大小', key: 'size', width: 100, render: row => formatFileSize(row.size) },
  {
    title: '状态', key: 'status', width: 100,
    render: row => h(NTag, { type: row.status === 'ACTIVE' ? 'success' : 'error', size: 'small' }, {
      default: () => row.status === 'ACTIVE' ? '正常' : '已删除',
    }),
  },
  { title: '上传时间', key: 'createdAt', width: 180, render: row => formatDateTime(row.createdAt) },
  createActionColumn<UploadRecord>({
    title: '操作', key: 'actions',
    render: row => h(NButton, {
      text: true,
      type: 'primary',
      size: 'small',
      disabled: !row.url,
      onClick: () => row.url && window.open(row.url, '_blank'),
    }, { default: () => '下载' }),
  }, 1),
]

table = useTable<UploadRecord, UploadRecordQuery>({
  key: 'system-upload-records',
  mode: 'paged',
  initialQuery: { module: '', originalName: '', refId: '', status: undefined },
  fetch: getUploadRecords,
  columns,
  rowKey: 'id',
  pageSize: 10,
  pageSizes: [10, 20, 50],
  onError: error => message.error((error as { message?: string }).message || '获取上传记录失败'),
})
</script>

<style scoped lang="scss">
.system-upload-records-view { @apply min-w-0; }
</style>
