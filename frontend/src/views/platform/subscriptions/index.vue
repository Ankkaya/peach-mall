<template>
  <PageContainer class="platform-subscriptions-view">
    <BaseTable :result="table" :query-fields="queryFields" :permission-checker="platformAuthStore.hasPermission" />
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, h, ref, type VNode } from 'vue'
import type { DataTableColumns } from 'naive-ui'
import { NButton, NSpace, NTag, useDialog, useMessage } from 'naive-ui'
import dayjs from 'dayjs'
import {
  cancelPlatformSubscription,
  getPlatformSubscriptions,
} from '@/api/platform-saas'
import BaseTable from '@/components/base/table/index.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import { useTable } from '@/composables/table/useTable'
import { usePlatformAuthStore } from '@/store'
import type { SubscriptionStatus, TenantSubscription } from '@/types'
import type { TableQueryField } from '@/types/table'
import { autoFitTableColumns, createActionColumn, createDefaultHiddenColumn, createIndexColumn } from '@/utils/table'
import { formatSubscriptionDuration } from '@/utils/platform-date-range'
import { getSubscriptionStatusMeta, subscriptionStatusOptions } from '@/utils/platform-display'

const platformAuthStore = usePlatformAuthStore()
const message = useMessage()
const dialog = useDialog()
const planOptions = ref<Array<{ label: string; value: number }>>([])

interface SubscriptionQuery {
  [key: string]: unknown
  keyword: string
  planId?: number
  status?: SubscriptionStatus
}

const queryFields = computed<TableQueryField<SubscriptionQuery>[]>(() => [
  { key: 'keyword', label: '租户', placeholder: '请输入租户名称或编码' },
  { key: 'planId', label: '套餐', type: 'select', options: planOptions.value },
  { key: 'status', label: '订阅状态', type: 'select', options: subscriptionStatusOptions },
])

const formatDate = (value?: string | null) => {
  return value ? dayjs(value).format('YYYY-MM-DD') : '-'
}

const formatDateTime = (value?: string | null) => {
  return value ? dayjs(value).format('YYYY-MM-DD HH:mm:ss') : '-'
}

const formatDateRange = (row: TenantSubscription) => {
  const rangeText = `${formatDate(row.startsAt)} 至 ${formatDate(row.expiresAt)}`
  const durationText = formatSubscriptionDuration(row.startsAt, row.expiresAt)
  return durationText ? `${rangeText}（${durationText}）` : rangeText
}

const formatLimit = (value?: number | null, unit = '') => {
  return value === null || value === undefined ? '不限' : `${value}${unit}`
}

const canCancelSubscription = (row: TenantSubscription) => {
  return platformAuthStore.hasPermission('platform:subscription:update') && row.status === 'ACTIVE'
}

const createColumns = (): DataTableColumns<TenantSubscription> => autoFitTableColumns([
  createIndexColumn<TenantSubscription>(),
  {
    title: '租户',
    key: 'tenant',
    render: (row) => row.tenant ? `${row.tenant.name}（${row.tenant.code}）` : '-',
  },
  {
    title: '套餐',
    key: 'plan',
    render: (row) => row.plan ? `${row.plan.name}（${row.plan.code}）` : '-',
  },
  {
    title: '订阅状态',
    key: 'status',
    render: (row) => {
      const meta = getSubscriptionStatusMeta(row.status)!
      return h(NTag, { type: meta.type, bordered: false }, { default: () => meta.label })
    },
  },
  {
    title: '订阅区间',
    key: 'subscriptionRange',
    render: (row) => formatDateRange(row),
  },
  createDefaultHiddenColumn({
    title: '用户上限',
    key: 'userLimit',
    render: (row) => formatLimit(row.plan?.userLimit, '人'),
  }),
  createDefaultHiddenColumn({
    title: '存储上限',
    key: 'storageLimit',
    render: (row) => formatLimit(row.plan?.storageLimitMb, 'MB'),
  }),
  createDefaultHiddenColumn({
    title: '更新时间',
    key: 'updatedAt',
    render: (row) => formatDateTime(row.updatedAt),
  }),
  createActionColumn<TenantSubscription>({
    title: '操作',
    key: 'actions',
    render: (row) => {
      const actions: VNode[] = []
      if (canCancelSubscription(row)) {
        actions.push(h(NButton, {
          text: true,
          type: 'error',
          onClick: () => handleCancel(row),
        }, { default: () => '取消订阅' }))
      }
      return actions.length ? h(NSpace, null, { default: () => actions }) : '-'
    },
  }, 1),
])

const columns = createColumns()
const table = useTable<TenantSubscription, SubscriptionQuery>({
  key: 'platform-subscriptions',
  mode: 'list',
  initialQuery: { keyword: '' },
  fetch: async (query) => {
    const rows = await getPlatformSubscriptions()
    planOptions.value = Array.from(new Map(rows
      .filter(row => row.plan)
      .map(row => [row.plan!.id, { label: `${row.plan!.name}（${row.plan!.code}）`, value: row.plan!.id }])).values())
    const keyword = query.keyword?.trim().toLocaleLowerCase()
    return rows.filter(row => (
      (!keyword || [row.tenant?.name, row.tenant?.code].some(value => value?.toLocaleLowerCase().includes(keyword)))
      && (query.planId === undefined || row.planId === query.planId)
      && (query.status === undefined || row.status === query.status)
    ))
  },
  columns,
  rowKey: 'id',
  onError: () => message.error('获取订阅数据失败'),
})

const handleCancel = (row: TenantSubscription) => {
  const tenantName = row.tenant ? `${row.tenant.name}（${row.tenant.code}）` : `订阅 ${row.id}`
  dialog.warning({
    title: '取消订阅',
    content: `确定取消「${tenantName}」的当前订阅吗？取消后该租户将不可继续使用。`,
    positiveText: '取消订阅',
    negativeText: '返回',
    onPositiveClick: async () => {
      try {
        await cancelPlatformSubscription(row.id)
        message.success('订阅已取消')
        await table.getData()
      } catch (error) {
        message.error((error as { message?: string }).message || '取消订阅失败')
      }
    },
  })
}

</script>

<style scoped lang="scss">
.platform-subscriptions-view { @apply min-w-0; }
</style>
