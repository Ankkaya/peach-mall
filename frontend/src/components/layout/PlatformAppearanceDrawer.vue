<template>
  <n-tooltip v-if="canView" trigger="hover">
    <template #trigger>
      <n-button quaternary circle aria-label="主题配置" @click="open">
        <template #icon><AppIcon icon="material-symbols:palette-outline" :size="20" /></template>
      </n-button>
    </template>
    主题配置
  </n-tooltip>

  <n-drawer v-model:show="visible" :width="380" display-directive="show" @after-leave="handleAfterLeave">
    <n-drawer-content title="主题配置" closable :native-scrollbar="false">
      <n-spin :show="loading">
        <n-alert type="info" :show-icon="true" class="mb-5">
          配置保存后作为所有租户后台的统一默认样式。
        </n-alert>

        <n-form :model="form" :disabled="!canUpdate" label-placement="top">
          <section class="setting-section">
            <h3>导航模式</h3>
            <n-radio-group v-model:value="form.navigationMode" class="w-full">
              <div class="navigation-cards">
                <n-radio value="module" class="navigation-card">
                  <strong>模块切换</strong><small>顶部切换模块，左侧展示当前模块</small>
                </n-radio>
                <n-radio value="all" class="navigation-card">
                  <strong>全部菜单</strong><small>左侧按模块多级展示全部功能</small>
                </n-radio>
              </div>
            </n-radio-group>
          </section>

          <n-divider>主题颜色</n-divider>
          <section class="setting-section">
            <div class="color-presets">
              <button
                v-for="color in presetColors"
                :key="color"
                type="button"
                class="color-preset"
                :class="{ 'color-preset--active': color.toUpperCase() === form.themeColor.toUpperCase() }"
                :style="{ background: color }"
                :aria-label="`使用主题色 ${color}`"
                @click="form.themeColor = color"
              />
              <n-color-picker v-model:value="form.themeColor" :show-alpha="false" :modes="['hex']" class="color-picker" />
            </div>
          </section>

          <n-divider>界面规格</n-divider>
          <section class="setting-section setting-fields">
            <n-form-item label="基础字号">
              <div class="slider-field"><n-slider v-model:value="form.fontSize" :min="12" :max="18" :step="1" /><span>{{ form.fontSize }}px</span></div>
            </n-form-item>
            <n-form-item label="页面密度">
              <n-radio-group v-model:value="form.density" name="density" class="w-full">
                <n-radio-button value="compact">紧凑</n-radio-button>
                <n-radio-button value="comfortable">舒适</n-radio-button>
                <n-radio-button value="spacious">宽松</n-radio-button>
              </n-radio-group>
            </n-form-item>
            <n-form-item label="组件圆角">
              <div class="slider-field"><n-slider v-model:value="form.borderRadius" :min="2" :max="16" :step="1" /><span>{{ form.borderRadius }}px</span></div>
            </n-form-item>
          </section>

          <n-divider>表单呈现</n-divider>
          <section class="setting-section">
            <n-radio-group v-model:value="form.dialogStyle">
              <n-space vertical>
                <n-radio value="adaptive">自适应：短表单弹框，长表单抽屉</n-radio>
                <n-radio value="modal">统一使用弹框</n-radio>
                <n-radio value="drawer">统一使用抽屉</n-radio>
              </n-space>
            </n-radio-group>
          </section>
        </n-form>
      </n-spin>

      <template #footer>
        <n-space justify="space-between" class="w-full">
          <n-button :disabled="!canUpdate" @click="restoreDefaults">恢复默认</n-button>
          <n-space>
            <n-button @click="visible = false">取消</n-button>
            <n-button v-if="canUpdate" type="primary" :loading="submitting" @click="save">保存配置</n-button>
          </n-space>
        </n-space>
      </template>
    </n-drawer-content>
  </n-drawer>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useMessage } from 'naive-ui'
import AppIcon from '@/components/common/AppIcon.vue'
import { DEFAULT_PLATFORM_APPEARANCE, type PlatformAppearance } from '@/api/platform-settings'
import { usePlatformAuthStore } from '@/store'
import { usePlatformAppearanceStore } from '@/store/modules/platform-appearance'

const platformAuthStore = usePlatformAuthStore()
const appearanceStore = usePlatformAppearanceStore()
const message = useMessage()
const visible = ref(false)
const loading = ref(false)
const submitting = ref(false)
const savedDuringOpen = ref(false)
const original = ref<PlatformAppearance>({ ...appearanceStore.appearance })
const form = reactive<PlatformAppearance>({ ...appearanceStore.appearance })
const presetColors = ['#18A058', '#646CFF', '#2080F0', '#7C3AED', '#D03050', '#F59E0B']
const canView = computed(() => platformAuthStore.hasPermission('platform:setting:view'))
const canUpdate = computed(() => platformAuthStore.hasPermission('platform:setting:update'))

watch(form, value => {
  if (visible.value && !loading.value && canUpdate.value) appearanceStore.apply({ ...value })
}, { deep: true })

async function open() {
  visible.value = true
  loading.value = true
  savedDuringOpen.value = false
  try {
    const value = await appearanceStore.loadForPlatform()
    original.value = { ...value }
    Object.assign(form, value)
  } catch (error) {
    message.error((error as { message?: string }).message || '主题配置加载失败')
  } finally {
    loading.value = false
  }
}

function restoreDefaults() {
  Object.assign(form, DEFAULT_PLATFORM_APPEARANCE)
}

async function save() {
  submitting.value = true
  try {
    const value = await appearanceStore.save({ ...form })
    original.value = { ...value }
    savedDuringOpen.value = true
    Object.assign(form, value)
    message.success('主题配置已保存')
    visible.value = false
  } catch (error) {
    message.error((error as { message?: string }).message || '主题配置保存失败')
  } finally {
    submitting.value = false
  }
}

function handleAfterLeave() {
  if (!savedDuringOpen.value) appearanceStore.apply(original.value)
  Object.assign(form, original.value)
}
</script>

<style scoped>
.setting-section h3 { margin: 0 0 12px; font-size: 14px; }
.navigation-cards { display: grid; gap: 10px; }
.navigation-card { width: 100%; margin: 0; padding: 12px; border: 1px solid rgba(148, 163, 184, .25); border-radius: var(--platform-radius); }
.navigation-card :deep(.n-radio__label) { display: inline-flex; flex-direction: column; gap: 3px; }
.navigation-card small { color: #94a3b8; font-size: 12px; font-weight: 400; }
.color-presets { display: grid; grid-template-columns: repeat(7, 1fr); align-items: center; gap: 10px; }
.color-preset { width: 28px; height: 28px; padding: 0; border: 3px solid transparent; border-radius: 50%; outline: 1px solid rgba(148, 163, 184, .25); cursor: pointer; }
.color-preset--active { border-color: white; box-shadow: 0 0 0 2px currentColor; }
.color-picker { width: 32px; }
.setting-fields :deep(.n-form-item:last-child) { margin-bottom: 0; }
.slider-field { width: 100%; display: flex; align-items: center; gap: 14px; }
.slider-field span { width: 38px; flex: 0 0 38px; color: #94a3b8; text-align: right; }
</style>
