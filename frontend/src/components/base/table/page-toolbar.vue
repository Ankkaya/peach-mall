<template>
  <n-card class="base-table-page-toolbar mb-4 bg-container transition-theme" :bordered="false">
    <div class="base-table-page-toolbar__content"><n-space align="center" wrap><slot /></n-space></div>
  </n-card>
</template>

<style scoped lang="scss">
.base-table-page-toolbar {
  &__content {
    @apply flex w-full items-center justify-start;
  }
}
</style>
