<template>
  <div class="base-table-pagination">
    <n-pagination
      :page="page"
      :page-size="pageSize"
      :page-sizes="pageSizes"
      :item-count="itemCount"
      :show-size-picker="showSizePicker"
      @update:page="emit('update:page', $event)"
      @update:page-size="emit('update:pageSize', $event)"
    />
  </div>
</template>

<script setup lang="ts">
defineOptions({
  name: 'BaseTablePagination',
})

withDefaults(defineProps<{
  page: number
  pageSize: number
  itemCount: number
  pageSizes?: number[]
  showSizePicker?: boolean
}>(), {
  pageSizes: () => [10, 20, 50, 100],
  showSizePicker: true,
})

const emit = defineEmits<{
  'update:page': [value: number]
  'update:pageSize': [value: number]
}>()
</script>

<style scoped lang="scss">
.base-table-pagination {
  @apply flex justify-end;
}
</style>
