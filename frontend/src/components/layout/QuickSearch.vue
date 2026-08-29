<template>
  <n-tooltip trigger="hover">
    <template #trigger>
      <n-button quaternary circle aria-label="快捷搜索" aria-keyshortcuts="Control+K Meta+K" @click="open">
        <template #icon><n-icon :size="20"><search-outline /></n-icon></template>
      </n-button>
    </template>
    快捷搜索 <span class="shortcut-hint">Ctrl K</span>
  </n-tooltip>

  <n-modal
    v-model:show="visible"
    preset="card"
    class="quick-search-modal"
    :bordered="false"
    :closable="false"
    :segmented="{ footer: 'soft' }"
    @after-leave="reset"
  >
    <n-input
      ref="inputRef"
      v-model:value="keyword"
      size="large"
      clearable
      placeholder="搜索菜单、页面或功能"
      @keydown="handleKeydown"
    >
      <template #prefix><n-icon :size="20"><search-outline /></n-icon></template>
    </n-input>

    <div class="quick-search-results layout-scrollbar">
      <n-empty v-if="!filteredOptions.length" description="没有匹配的页面" />
      <button
        v-for="(option, index) in filteredOptions"
        :key="option.key"
        type="button"
        class="quick-search-result"
        :class="{ 'quick-search-result--active': index === activeIndex }"
        @mouseenter="activeIndex = index"
        @click="select(option)"
      >
        <span class="quick-search-result__icon" aria-hidden="true">
          <component v-if="option.icon" :is="option.icon" />
        </span>
        <span class="quick-search-result__content">
          <strong>{{ option.label }}</strong>
          <small>{{ option.trail }}</small>
        </span>
        <span class="quick-search-result__enter">↵</span>
      </button>
    </div>

    <template #footer>
      <div class="quick-search-footer">
        <span><kbd>↑</kbd><kbd>↓</kbd> 切换</span>
        <span><kbd>Enter</kbd> 打开</span>
        <span><kbd>Esc</kbd> 关闭</span>
      </div>
    </template>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { InputInst, MenuOption } from 'naive-ui'
import { SearchOutline } from '@vicons/ionicons5'

type SearchOption = {
  key: string
  label: string
  trail: string
  icon?: MenuOption['icon']
  source: MenuOption
}

const props = defineProps<{ options: MenuOption[] }>()
const emit = defineEmits<{ select: [key: string | number, item: MenuOption] }>()
const visible = ref(false)
const keyword = ref('')
const activeIndex = ref(0)
const inputRef = ref<InputInst>()

const flattenedOptions = computed(() => flattenOptions(props.options))
const filteredOptions = computed(() => {
  const query = keyword.value.trim().toLocaleLowerCase()
  const source = query
    ? flattenedOptions.value.filter(option => `${option.label} ${option.trail}`.toLocaleLowerCase().includes(query))
    : flattenedOptions.value
  return source.slice(0, 10)
})

watch(filteredOptions, () => { activeIndex.value = 0 })

function flattenOptions(options: MenuOption[], parents: string[] = []): SearchOption[] {
  return options.flatMap(option => {
    const label = typeof option.label === 'string' ? option.label : String(option.key ?? '')
    const trail = [...parents, label]
    if (option.children?.length) return flattenOptions(option.children, trail)
    const key = String(option.key ?? '')
    return key.startsWith('/')
      ? [{ key, label, trail: parents.join(' / ') || '首页', icon: option.icon, source: option }]
      : []
  })
}

function open() {
  visible.value = true
  void nextTick(() => inputRef.value?.focus())
}

function reset() {
  keyword.value = ''
  activeIndex.value = 0
}

function select(option: SearchOption) {
  visible.value = false
  emit('select', option.key, option.source)
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    activeIndex.value = filteredOptions.value.length ? (activeIndex.value + 1) % filteredOptions.value.length : 0
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    activeIndex.value = filteredOptions.value.length
      ? (activeIndex.value - 1 + filteredOptions.value.length) % filteredOptions.value.length
      : 0
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const option = filteredOptions.value[activeIndex.value]
    if (option) select(option)
  } else if (event.key === 'Escape') {
    visible.value = false
  }
}

function handleGlobalShortcut(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase() === 'k') {
    event.preventDefault()
    visible.value ? (visible.value = false) : open()
  }
}

onMounted(() => window.addEventListener('keydown', handleGlobalShortcut))
onBeforeUnmount(() => window.removeEventListener('keydown', handleGlobalShortcut))
</script>

<style scoped>
.shortcut-hint { margin-left: 4px; opacity: .65; }
.quick-search-results { max-height: min(52vh, 440px); margin-top: 14px; overflow-y: auto; }
.quick-search-result { width: 100%; display: flex; align-items: center; gap: 12px; padding: 11px 12px; border: 0; border-radius: var(--platform-radius); color: rgb(var(--base-text-color)); background: transparent; text-align: left; cursor: pointer; }
.quick-search-result--active { color: rgb(var(--primary-color)); background: color-mix(in srgb, rgb(var(--primary-color)) 11%, transparent); }
.quick-search-result__icon { width: 32px; height: 32px; display: grid; flex: 0 0 32px; place-items: center; border-radius: calc(var(--platform-radius) - 2px); background: rgba(148, 163, 184, .13); }
.quick-search-result__content { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.quick-search-result__content strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
.quick-search-result__content small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #94a3b8; }
.quick-search-result__enter { opacity: 0; font-size: 18px; }
.quick-search-result--active .quick-search-result__enter { opacity: .7; }
.quick-search-footer { display: flex; flex-wrap: wrap; gap: 18px; color: #94a3b8; font-size: 12px; }
kbd { min-width: 22px; display: inline-block; margin-right: 3px; padding: 1px 5px; border: 1px solid rgba(148, 163, 184, .35); border-radius: 4px; color: rgb(var(--base-text-color)); background: rgba(148, 163, 184, .1); text-align: center; }
:global(.quick-search-modal) { width: min(630px, calc(100vw - 32px)); position: fixed; top: 8vh; left: 0; right: 0; }
</style>
