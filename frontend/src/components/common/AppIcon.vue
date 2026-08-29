<template>
  <img
    v-if="!useLocalIcon && iconUrl && !useMask"
    :src="iconUrl"
    :alt="altText"
    :style="sizeStyle"
    class="inline-block object-contain align-middle"
  >
  <span
    v-else-if="!useLocalIcon && iconUrl && useMask"
    :aria-label="altText"
    :style="maskStyle"
    class="inline-block align-middle"
  />
  <n-icon v-else-if="useLocalIcon" :size="size" :color="color" class="align-middle" :aria-label="altText">
    <component :is="iconComponent" />
  </n-icon>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { NIcon } from 'naive-ui'
import { hasMenuIcon, resolveMenuIcon } from '@/utils/menu-icon-registry'

const props = withDefaults(defineProps<{
  icon?: string | null
  iconUrl?: string | null
  size?: number | string
  alt?: string
  useMask?: boolean
  color?: string
}>(), {
  icon: '',
  iconUrl: '',
  size: 18,
  alt: '',
  useMask: false,
  color: 'currentColor',
})

const iconComponent = computed(() => resolveMenuIcon(props.icon))
const useLocalIcon = computed(() => hasMenuIcon(props.icon))
const sizeStyle = computed(() => {
  const size = typeof props.size === 'number' ? `${props.size}px` : props.size
  return { width: size, height: size }
})
const maskStyle = computed(() => ({
  ...sizeStyle.value,
  backgroundColor: props.color,
  maskImage: `url(${props.iconUrl})`,
  maskSize: 'contain',
  maskRepeat: 'no-repeat',
  maskPosition: 'center',
  WebkitMaskImage: `url(${props.iconUrl})`,
  WebkitMaskSize: 'contain',
  WebkitMaskRepeat: 'no-repeat',
  WebkitMaskPosition: 'center',
}))
const altText = computed(() => props.alt || props.icon || 'icon')
</script>
