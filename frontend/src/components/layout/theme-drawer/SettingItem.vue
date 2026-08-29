<template>
  <div class="setting-item">
    <div class="setting-item__label">
      <span>{{ label }}</span>
      <slot name="suffix" />
    </div>
    <div class="setting-item__control"><slot /></div>
  </div>
</template>

<script setup lang="ts">
defineProps<{ label: string }>()
</script>

<style scoped>
.setting-item { min-height: 32px; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.setting-item__label { min-width: 0; display: inline-flex; align-items: center; gap: 8px; }
.setting-item__control { flex: 0 0 auto; }
</style>
