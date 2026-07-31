<template>
  <PageContainer class="system-upload-records-view">
    <BaseTable :result="table" :query-fields="queryFields" />
    <LogDetailDrawer
      v-model:show="correlationVisible"
      title="上传请求关联"
      :sections="correlationSections"
    >
      <CorrelationLinks
        v-if="correlationRecord"
        :request-id="correlationRecord.requestId"
        :trace-id="correlationRecord.traceId"
      />
    </LogDetailDrawer>
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, h, ref } from 'vue'
import { NButton, NImage, NSpace, NTag, useMessage } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { getUploadRecords, type UploadRecord } from '@/api/upload-records'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { useTable } from '@/composables/table/useTable'
import type { TableHookResult, TableQueryField } from '@/types/table'
import { createActionColumn, createIndexColumn } from '@/utils/table'
import CorrelationLinks from '@/views/system/logs/components/CorrelationLinks.vue'
import LogDetailDrawer, { type LogDetailSection } from '@/views/system/logs/components/LogDetailDrawer.vue'

type UploadRecordQuery = {
  module: string
  originalName: string
  refId: string
  status?: string
}

const message = useMessage()
const correlationVisible = ref(false)
const correlationRecord = ref<UploadRecord | null>(null)
const correlationSections = computed<LogDetailSection[]>(() => correlationRecord.value ? [{
  title: '上传元数据',
  content: {
    id: correlationRecord.value.id,
    originalName: correlationRecord.value.originalName,
    module: correlationRecord.value.module,
    refId: correlationRecord.value.refId,
    createdAt: correlationRecord.value.createdAt,
  },
}] : [])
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

function formatFileSize(size: number | null): string {
  if (size === null) return '-'
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(2)} KB`
  if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(2)} MB`
  return `${(size / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function formatDateTime(value?: string | null) {
  if (!value) return '-'
  return new Date(value).toLocaleString('zh-CN', { hour12: false })
}

function isImage(mimeType: string | null) {
  return typeof mimeType === 'string' && mimeType.startsWith('image/')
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
  { title: 'requestId', key: 'requestId', width: 180, ellipsis: { tooltip: true }, render: row => row.requestId || '-' },
  { title: 'traceId', key: 'traceId', width: 180, ellipsis: { tooltip: true }, render: row => row.traceId || '-' },
  {
    title: '状态', key: 'status', width: 100,
    render: row => h(NTag, { type: row.status === 'ACTIVE' ? 'success' : 'error', size: 'small' }, {
      default: () => row.status === 'ACTIVE' ? '正常' : row.status === 'DELETED' ? '已删除' : row.status || '-',
    }),
  },
  { title: '上传时间', key: 'createdAt', width: 180, render: row => formatDateTime(row.createdAt) },
  createActionColumn<UploadRecord>({
    title: '操作', key: 'actions',
    render: row => h(NSpace, { size: 8 }, { default: () => [
      h(NButton, {
        tag: 'a', href: row.url || undefined, target: '_blank', rel: 'noopener noreferrer',
        text: true, type: 'primary', size: 'small', disabled: !row.url,
      }, { default: () => '下载' }),
      h(NButton, {
        text: true, type: 'primary', size: 'small', disabled: !row.requestId && !row.traceId,
        onClick: () => { correlationRecord.value = row; correlationVisible.value = true },
      }, { default: () => '关联' }),
    ] }),
  }, 2),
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
