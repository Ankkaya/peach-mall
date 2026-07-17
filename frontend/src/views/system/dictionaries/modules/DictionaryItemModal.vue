<template>
  <n-modal v-model:show="visible" class="dictionary-item-modal" :title="isEdit ? '编辑字典项' : '新增字典项'" preset="card">
    <n-form ref="formRef" :model="form" :rules="rules" label-width="90px">
      <n-form-item label="所属字典"><n-input :value="dictionaryType?.name || '-'" disabled /></n-form-item>
      <n-form-item label="标签" path="label"><n-input v-model:value="form.label" placeholder="请输入显示标签" /></n-form-item>
      <n-form-item label="值" path="value"><n-input v-model:value="form.value" placeholder="请输入字典项值" /></n-form-item>
      <n-form-item label="颜色" path="color"><n-color-picker v-model:value="form.color" :show-alpha="false" clearable /></n-form-item>
      <n-form-item label="排序" path="sort"><n-input-number v-model:value="form.sort" :min="0" :max="9999" class="w-full" /></n-form-item>
      <n-form-item label="状态" path="isEnabled"><n-switch v-model:value="form.isEnabled" /></n-form-item>
      <n-form-item label="备注" path="remark"><n-input v-model:value="form.remark" type="textarea" placeholder="请输入备注" /></n-form-item>
    </n-form>
    <template #footer><n-space justify="end"><n-button @click="visible = false">取消</n-button><n-button type="primary" :loading="submitting" @click="submit">确定</n-button></n-space></template>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { FormInst, FormRules } from 'naive-ui'
import { useMessage } from 'naive-ui'
import { createDictionaryItem, updateDictionaryItem } from '@/api/dictionaries'
import type { CreateDictionaryItemDto, DictionaryItem, DictionaryType } from '@/types'
import type { TableOperateType } from '@/composables/table/useTableOperate'

const props = defineProps<{ show: boolean; operateType: TableOperateType; editingData: DictionaryItem | null; dictionaryType: DictionaryType | null }>()
const emit = defineEmits<{ 'update:show': [value: boolean]; submitted: [type: TableOperateType] }>()
const message = useMessage(); const formRef = ref<FormInst>(); const submitting = ref(false)
const visible = computed({ get: () => props.show, set: value => emit('update:show', value) }); const isEdit = computed(() => props.operateType === 'edit')
const form = reactive<CreateDictionaryItemDto>({ typeId: 0, label: '', value: '', color: '', isEnabled: true, sort: 0, remark: '' })
const rules: FormRules = { label: [{ required: true, message: '请输入标签', trigger: 'blur' }], value: [{ required: true, message: '请输入值', trigger: 'blur' }] }
watch(() => props.show, show => { if (!show) return; Object.assign(form, props.editingData ? { typeId: props.editingData.typeId, label: props.editingData.label, value: props.editingData.value, color: props.editingData.color || '', isEnabled: props.editingData.isEnabled, sort: props.editingData.sort, remark: props.editingData.remark || '' } : { typeId: props.dictionaryType?.id || 0, label: '', value: '', color: '', isEnabled: true, sort: 0, remark: '' }); formRef.value?.restoreValidation() })
async function submit() { if (!formRef.value || !props.dictionaryType) return; form.typeId = props.dictionaryType.id; await formRef.value.validate(async errors => { if (errors) return; submitting.value = true; try { if (isEdit.value && props.editingData) await updateDictionaryItem(props.editingData.id, form); else await createDictionaryItem(form); message.success(isEdit.value ? '更新成功' : '创建成功'); emit('submitted', props.operateType); visible.value = false } catch (error) { message.error((error as { message?: string }).message || '操作失败') } finally { submitting.value = false } }) }
</script>

<style scoped lang="scss">.dictionary-item-modal { width: 520px; }</style>
