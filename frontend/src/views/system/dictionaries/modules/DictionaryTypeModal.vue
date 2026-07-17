<template>
  <n-modal v-model:show="visible" class="dictionary-type-modal" :title="isEdit ? '编辑字典类型' : '新增字典类型'" preset="card">
    <n-form ref="formRef" :model="form" :rules="rules" label-width="90px">
      <n-form-item label="字典名称" path="name"><n-input v-model:value="form.name" placeholder="请输入字典名称" /></n-form-item>
      <n-form-item label="字典编码" path="code"><n-input v-model:value="form.code" placeholder="如: common_status" /></n-form-item>
      <n-form-item label="排序" path="sort"><n-input-number v-model:value="form.sort" :min="0" :max="9999" class="w-full" /></n-form-item>
      <n-form-item label="状态" path="isEnabled"><n-switch v-model:value="form.isEnabled" /></n-form-item>
      <n-form-item label="说明" path="description"><n-input v-model:value="form.description" type="textarea" placeholder="请输入说明" /></n-form-item>
    </n-form>
    <template #footer><n-space justify="end"><n-button @click="visible = false">取消</n-button><n-button type="primary" :loading="submitting" @click="submit">确定</n-button></n-space></template>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { FormInst, FormRules } from 'naive-ui'
import { useMessage } from 'naive-ui'
import { createDictionaryType, updateDictionaryType } from '@/api/dictionaries'
import type { CreateDictionaryTypeDto, DictionaryType } from '@/types'
import type { TableOperateType } from '@/composables/table/useTableOperate'

const props = defineProps<{ show: boolean; operateType: TableOperateType; editingData: DictionaryType | null }>()
const emit = defineEmits<{ 'update:show': [value: boolean]; submitted: [type: TableOperateType] }>()
const message = useMessage(); const formRef = ref<FormInst>(); const submitting = ref(false)
const visible = computed({ get: () => props.show, set: value => emit('update:show', value) }); const isEdit = computed(() => props.operateType === 'edit')
const form = reactive<CreateDictionaryTypeDto>({ name: '', code: '', description: '', isEnabled: true, sort: 0 })
const rules: FormRules = { name: [{ required: true, message: '请输入字典名称', trigger: 'blur' }], code: [{ required: true, message: '请输入字典编码', trigger: 'blur' }, { pattern: /^[a-z][a-z0-9_:-]*$/, message: '编码格式不正确', trigger: 'blur' }] }
watch(() => props.show, show => { if (!show) return; Object.assign(form, props.editingData ? { name: props.editingData.name, code: props.editingData.code, description: props.editingData.description || '', isEnabled: props.editingData.isEnabled, sort: props.editingData.sort } : { name: '', code: '', description: '', isEnabled: true, sort: 0 }); formRef.value?.restoreValidation() })
async function submit() { if (!formRef.value) return; await formRef.value.validate(async errors => { if (errors) return; submitting.value = true; try { if (isEdit.value && props.editingData) await updateDictionaryType(props.editingData.id, form); else await createDictionaryType(form); message.success(isEdit.value ? '更新成功' : '创建成功'); emit('submitted', props.operateType); visible.value = false } catch (error) { message.error((error as { message?: string }).message || '操作失败') } finally { submitting.value = false } }) }
</script>

<style scoped lang="scss">.dictionary-type-modal { width: 520px; }</style>
