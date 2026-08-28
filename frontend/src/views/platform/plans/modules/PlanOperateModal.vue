<template>
  <SmartFormContainer
    v-model:show="visible"
    :title="isEdit ? '编辑套餐' : '新增套餐'"
    :form-item-count="9"
    drawer-width="720"
  >
    <n-form ref="formRef" :model="form" :rules="rules" label-width="120px">
      <n-form-item label="套餐名称" path="name">
        <n-input v-model:value="form.name" placeholder="请输入套餐名称" />
      </n-form-item>
      <n-form-item label="说明" path="description">
        <n-input v-model:value="form.description" type="textarea" placeholder="请输入套餐说明" />
      </n-form-item>
      <n-form-item label="价格（元）" path="priceYuan">
        <n-input-number v-model:value="form.priceYuan" class="w-full" :min="0" :precision="2" />
      </n-form-item>
      <n-form-item label="用户上限" path="userLimit">
        <n-input-number v-model:value="form.userLimit" class="w-full" :min="1" clearable placeholder="留空表示不限" />
      </n-form-item>
      <n-form-item label="存储上限（MB）" path="storageLimitMb">
        <n-input-number v-model:value="form.storageLimitMb" class="w-full" :min="1" clearable placeholder="留空表示不限" />
      </n-form-item>
      <n-form-item label="订阅天数" path="durationDays">
        <n-input-number v-model:value="form.durationDays" class="w-full" :min="1" />
      </n-form-item>
      <n-form-item label="功能目录" path="menuIds">
        <n-spin :show="menusLoading" class="w-full">
          <n-tree
            v-if="menuOptions.length"
            block-line
            checkable
            cascade
            default-expand-all
            :data="menuOptions"
            :checked-keys="form.menuIds"
            @update:checked-keys="handleMenuKeys"
          />
          <n-empty v-else description="暂无可配置功能" />
        </n-spin>
      </n-form-item>
      <n-form-item label="启用" path="isEnabled">
        <n-switch v-model:value="form.isEnabled" />
      </n-form-item>
      <n-form-item label="排序" path="sort">
        <n-input-number v-model:value="form.sort" class="w-full" :min="0" />
      </n-form-item>
    </n-form>
    <template #footer>
      <n-space justify="end">
        <n-button @click="visible = false">取消</n-button>
        <n-button type="primary" :loading="submitting" @click="submit">确定</n-button>
      </n-space>
    </template>
  </SmartFormContainer>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { FormInst, FormRules, TreeOption } from 'naive-ui'
import { useMessage } from 'naive-ui'
import {
  createPlatformPlan,
  getPlatformMenus,
  updatePlatformPlan,
} from '@/api/platform-saas'
import SmartFormContainer from '@/components/common/SmartFormContainer.vue'
import type { CreateSaasPlanDto, Menu, SaasPlan } from '@/types'
import type { TableOperateType } from '@/composables/table/useTableOperate'

const props = defineProps<{
  show: boolean
  operateType: TableOperateType
  editingData: SaasPlan | null
}>()
const emit = defineEmits<{
  'update:show': [value: boolean]
  submitted: [type: TableOperateType]
}>()

const message = useMessage()
const formRef = ref<FormInst>()
const submitting = ref(false)
const menusLoading = ref(false)
const menus = ref<Menu[]>([])
const visible = computed({
  get: () => props.show,
  set: value => emit('update:show', value),
})
const isEdit = computed(() => props.operateType === 'edit')
const form = reactive({
  name: '',
  description: '',
  priceYuan: 0 as number | null,
  userLimit: null as number | null,
  storageLimitMb: null as number | null,
  durationDays: 365 as number | null,
  menuIds: [] as number[],
  isEnabled: true,
  sort: 0,
})
const rules: FormRules = {
  name: [
    { required: true, message: '请输入套餐名称', trigger: 'blur' },
    { min: 2, message: '套餐名称至少2位', trigger: 'blur' },
  ],
  durationDays: [{ required: true, type: 'number', message: '请输入订阅天数', trigger: 'change' }],
}

const menuOptions = computed<TreeOption[]>(() => toTreeOptions(menus.value))

watch(() => props.show, async show => {
  if (!show) return
  Object.assign(form, props.editingData ? {
    name: props.editingData.name,
    description: props.editingData.description || '',
    priceYuan: props.editingData.priceCents / 100,
    userLimit: props.editingData.userLimit ?? null,
    storageLimitMb: props.editingData.storageLimitMb ?? null,
    durationDays: props.editingData.durationDays ?? null,
    menuIds: [...(props.editingData.menuIds || [])],
    isEnabled: props.editingData.isEnabled,
    sort: props.editingData.sort,
  } : {
    name: '',
    description: '',
    priceYuan: 0,
    userLimit: null,
    storageLimitMb: null,
    durationDays: 365,
    menuIds: [],
    isEnabled: true,
    sort: 0,
  })
  formRef.value?.restoreValidation()
  await loadMenus()
  if (!isEdit.value && form.menuIds.length === 0) {
    form.menuIds = flattenMenus(menus.value)
      .filter(menu => menu.defaultGranted)
      .map(menu => menu.id)
  }
})

async function loadMenus() {
  menusLoading.value = true
  try {
    menus.value = await getPlatformMenus('tree')
  } catch (error) {
    message.error((error as { message?: string }).message || '功能目录加载失败')
  } finally {
    menusLoading.value = false
  }
}

function toTreeOptions(list: Menu[]): TreeOption[] {
  return list.map(menu => ({
    key: menu.id,
    label: menu.code.startsWith('module:')
      ? `【模块】${menu.name}`
      : menu.type === 'button'
        ? `【权限】${menu.name}${menu.permission ? `（${menu.permission}）` : ''}`
        : `【功能】${menu.name}`,
    children: menu.children?.length ? toTreeOptions(menu.children) : undefined,
  }))
}

function flattenMenus(list: Menu[]): Menu[] {
  return list.flatMap(menu => [menu, ...flattenMenus(menu.children || [])])
}

function handleMenuKeys(keys: Array<string | number>) {
  form.menuIds = keys.map(Number).filter(Number.isInteger)
}

async function submit() {
  if (!formRef.value) return
  await formRef.value.validate(async errors => {
    if (errors) return
    const payload: CreateSaasPlanDto = {
      name: form.name,
      description: form.description || null,
      priceCents: Math.round((form.priceYuan ?? 0) * 100),
      userLimit: form.userLimit,
      storageLimitMb: form.storageLimitMb,
      durationDays: form.durationDays ?? 1,
      menuIds: [...form.menuIds],
      isEnabled: form.isEnabled,
      sort: form.sort,
    }
    submitting.value = true
    try {
      if (isEdit.value && props.editingData) {
        await updatePlatformPlan(props.editingData.id, payload)
      } else {
        await createPlatformPlan(payload)
      }
      message.success(isEdit.value ? '套餐已更新' : '套餐已创建')
      emit('submitted', props.operateType)
      visible.value = false
    } catch (error) {
      message.error((error as { message?: string }).message || '保存套餐失败')
    } finally {
      submitting.value = false
    }
  })
}
</script>
