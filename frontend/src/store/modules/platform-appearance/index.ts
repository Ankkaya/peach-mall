import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  DEFAULT_PLATFORM_APPEARANCE,
  getPlatformAppearance,
  getPublicPlatformAppearance,
  updatePlatformAppearance,
  type PlatformAppearance,
} from '@/api/platform-settings'
import { useThemeStore } from '@/store/modules/theme'

const DENSITY_SPACING = {
  compact: { page: 12, gap: 8, control: 30 },
  comfortable: { page: 16, gap: 12, control: 34 },
  spacious: { page: 20, gap: 16, control: 38 },
} as const

export const usePlatformAppearanceStore = defineStore('platform-appearance', () => {
  const appearance = ref<PlatformAppearance>({ ...DEFAULT_PLATFORM_APPEARANCE })
  const loaded = ref(false)
  const loading = ref(false)
  const dialogStyle = computed(() => appearance.value.dialogStyle)

  function apply(value: PlatformAppearance = appearance.value) {
    appearance.value = { ...value }
    const spacing = DENSITY_SPACING[value.density]
    const root = document.documentElement
    root.style.fontSize = `${value.fontSize}px`
    root.style.setProperty('--page-spacing', `${spacing.page}px`)
    root.style.setProperty('--component-gap', `${spacing.gap}px`)
    root.style.setProperty('--control-height', `${spacing.control}px`)
    root.style.setProperty('--platform-radius', `${value.borderRadius}px`)
    root.dataset.density = value.density
    useThemeStore().setPlatformAppearance(value.themeColor, value.borderRadius)
  }

  async function loadPublic() {
    if (loaded.value || loading.value) return appearance.value
    loading.value = true
    try {
      appearance.value = await getPublicPlatformAppearance()
    } catch {
      appearance.value = { ...DEFAULT_PLATFORM_APPEARANCE }
    } finally {
      loaded.value = true
      loading.value = false
      apply()
    }
    return appearance.value
  }

  async function loadForPlatform() {
    loading.value = true
    try {
      appearance.value = await getPlatformAppearance()
      loaded.value = true
      apply()
      return appearance.value
    } finally {
      loading.value = false
    }
  }

  async function save(value: PlatformAppearance) {
    loading.value = true
    try {
      appearance.value = await updatePlatformAppearance(value)
      loaded.value = true
      apply()
      return appearance.value
    } finally {
      loading.value = false
    }
  }

  return { appearance, loaded, loading, dialogStyle, apply, loadPublic, loadForPlatform, save }
})
