<template>
  <div class="json-diff-viewer">
    <n-text strong>字段级变更</n-text>
    <n-empty v-if="rows.length === 0" description="无可展示的脱敏字段变更" class="py-4" />
    <n-data-table
      v-else
      class="mt-2"
      :columns="columns"
      :data="rows"
      :pagination="false"
      :max-height="360"
      :row-key="rowKey"
      size="small"
      striped
    />
  </div>
</template>

<script setup lang="ts">
import { computed, h } from 'vue'
import { NCode, NTag, type DataTableColumns } from 'naive-ui'
import type { JsonValue } from '@/api/system-logs'

interface DiffValue {
  before?: JsonValue
  after?: JsonValue
}

interface DiffRow {
  path: string
  kind: 'added' | 'removed' | 'changed'
  before?: JsonValue
  after?: JsonValue
}

const props = defineProps<{
  beforeValue: JsonValue | null
  afterValue: JsonValue | null
  diff: JsonValue | null
}>()

function isRecord(value: JsonValue | undefined): value is { [key: string]: JsonValue } {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function diffValue(value: JsonValue): DiffValue | null {
  if (!isRecord(value)) return null
  return {
    ...('before' in value ? { before: value.before } : {}),
    ...('after' in value ? { after: value.after } : {}),
  }
}

const rows = computed<DiffRow[]>(() => {
  // before/after are accepted only as backend-sanitized context. They are intentionally
  // never used to synthesize a fallback diff when the backend did not provide one.
  const safeDiff = props.diff ?? undefined
  if (props.beforeValue === undefined || props.afterValue === undefined || !isRecord(safeDiff)) return []
  return Object.entries(safeDiff).flatMap(([path, rawValue]) => {
    const value = diffValue(rawValue)
    if (!value) return []
    const kind = value.before === null || value.before === undefined
      ? 'added'
      : value.after === null || value.after === undefined
        ? 'removed'
        : 'changed'
    return [{ path, kind, before: value.before, after: value.after }]
  })
})

const rowKey = (row: DiffRow) => row.path

function format(value: JsonValue | undefined): string {
  if (value === undefined) return '-'
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}

const kindLabels = {
  added: { label: '新增', type: 'success' as const },
  removed: { label: '移除', type: 'error' as const },
  changed: { label: '变更', type: 'warning' as const },
}
const columns: DataTableColumns<DiffRow> = [
  { title: '字段', key: 'path', minWidth: 140, ellipsis: { tooltip: true } },
  {
    title: '类型', key: 'kind', width: 82,
    render: row => h(NTag, { type: kindLabels[row.kind].type, size: 'small' }, { default: () => kindLabels[row.kind].label }),
  },
  { title: '变更前', key: 'before', minWidth: 200, render: row => h(NCode, { code: format(row.before), wordWrap: true }) },
  { title: '变更后', key: 'after', minWidth: 200, render: row => h(NCode, { code: format(row.after), wordWrap: true }) },
]
</script>
