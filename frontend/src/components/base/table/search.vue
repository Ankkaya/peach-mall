<template>
  <n-card
    class="base-table-search mb-4 bg-container transition-theme"
    content-style="padding-bottom: 0;"
    :bordered="false"
  >
    <QueryForm :model="table.query" @search="table.search">
      <n-form-item v-for="field in visibleQueryFields" :key="field.key" :label="field.label">
        <slot
          :name="`query-${field.key}`"
          :field="field"
          :query="table.query"
          :set-value="(value: unknown) => updateQuery(field.key, value)"
        >
          <component :is="renderQueryField(field)" />
        </slot>
      </n-form-item>
      <n-form-item>
        <n-space align="center" justify="end">
          <n-button v-if="advancedFields.length" text type="primary" @click="advancedVisible = !advancedVisible">
            {{ advancedVisible ? '收起高级筛选' : '高级筛选' }}
          </n-button>
          <n-button @click="table.reset">重置</n-button>
          <n-button type="primary" :loading="table.loading" @click="table.search">查询</n-button>
        </n-space>
      </n-form-item>
    </QueryForm>
  </n-card>
</template>

<script setup lang="ts" generic="T extends object, Q extends Record<string, unknown>">
import { computed, h, ref } from 'vue'
import type { Component } from 'vue'
import { NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui'
import QueryForm from './query-form.vue'
import type { DataTableController, TableQueryField } from '@/types/table'

defineOptions({
  name: 'BaseTableSearch',
})

const props = defineProps<{
  table: DataTableController<T, Q>
  queryFields: TableQueryField<Q>[]
}>()

const advancedVisible = ref(false)
const basicFields = computed(() => props.queryFields.filter(field => !field.advanced))
const advancedFields = computed(() => props.queryFields.filter(field => field.advanced))
const visibleQueryFields = computed(() => advancedVisible.value
  ? [...basicFields.value, ...advancedFields.value]
  : basicFields.value)

function getQueryComponent(type: TableQueryField<Q>['type']): Component {
  switch (type) {
    case 'select': return NSelect
    case 'number': return NInputNumber
    case 'date':
    case 'date-range': return NDatePicker
    case 'date-time-range': return NDatePicker
    default: return NInput
  }
}

function getQueryComponentProps(field: TableQueryField<Q>) {
  return {
    clearable: field.clearable ?? true,
    disabled: field.disabled,
    placeholder: field.placeholder ?? `请输入${field.label}`,
    ...(field.type === 'select' ? { options: field.options ?? [] } : {}),
    ...(field.type === 'select' ? { filterable: true } : {}),
    ...(field.type === 'number' ? { showButton: false } : {}),
    ...(field.type === 'date' ? { type: 'date' } : {}),
    ...(field.type === 'date-range' ? { type: 'daterange' } : {}),
    ...(field.type === 'date-time-range' ? { type: 'datetimerange', clearable: false } : {}),
  }
}

function renderQueryField(field: TableQueryField<Q>) {
  return h(getQueryComponent(field.type), {
    ...getQueryComponentProps(field),
    value: props.table.query[field.key],
    'onUpdate:value': (value: unknown) => updateQuery(field.key, value),
  })
}

function updateQuery<K extends keyof Q>(key: K, value: unknown) {
  props.table.setQueryValue(key, value as Q[K])
}
</script>
