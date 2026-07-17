<template>
  <n-modal v-model:show="visible" class="role-operate-modal" :title="isEdit ? '编辑角色' : '新增角色'" preset="card">
    <n-form ref="formRef" :model="form" :rules="rules" label-width="80px">
      <n-form-item label="角色名称" path="name"><n-input v-model:value="form.name" placeholder="请输入角色名称" /></n-form-item>
      <n-form-item label="角色编码" path="code">
        <n-input v-model:value="form.code" placeholder="请输入角色编码" :disabled="isEdit" />
      </n-form-item>
      <n-form-item label="描述" path="description"><n-input v-model:value="form.description" type="textarea" placeholder="请输入描述" /></n-form-item>
    </n-form>
    <template #footer>
      <n-space justify="end">
        <n-button @click="visible = false">取消</n-button>
        <n-button type="primary" :loading="submitting" @click="submit">确定</n-button>
      </n-space>
    </template>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { FormInst, FormRules } from 'naive-ui'
import { useMessage } from 'naive-ui'
import { createRole, updateRole } from '@/api/roles'
import type { Role } from '@/types'
import type { TableOperateType } from '@/composables/table/useTableOperate'

const props = defineProps<{ show: boolean; operateType: TableOperateType; editingData: Role | null }>()
const emit = defineEmits<{ 'update:show': [value: boolean]; submitted: [type: TableOperateType] }>()
const message = useMessage()
const formRef = ref<FormInst>()
const submitting = ref(false)
const form = reactive({ name: '', code: '', description: '' })
const visible = computed({ get: () => props.show, set: value => emit('update:show', value) })
const isEdit = computed(() => props.operateType === 'edit')
const rules: FormRules = {
  name: [{ required: true, message: '请输入角色名称', trigger: 'blur' }],
  code: [
    { required: true, message: '请输入角色编码', trigger: 'blur' },
    { pattern: /^[a-z0-9_]+$/, message: '只能包含小写字母、数字和下划线', trigger: 'blur' },
  ],
}

watch(() => props.show, show => {
  if (!show) return
  Object.assign(form, props.editingData
    ? { name: props.editingData.name, code: props.editingData.code, description: props.editingData.description || '' }
    : { name: '', code: '', description: '' })
  formRef.value?.restoreValidation()
})

async function submit() {
  if (!formRef.value) return
  await formRef.value.validate(async errors => {
    if (errors) return
    submitting.value = true
    try {
      if (isEdit.value && props.editingData) {
        await updateRole(props.editingData.id, { name: form.name, description: form.description })
      } else {
        await createRole({ name: form.name, code: form.code, description: form.description })
      }
      message.success(isEdit.value ? '更新成功' : '创建成功')
      emit('submitted', props.operateType)
      visible.value = false
    } catch (error) {
      message.error((error as { message?: string }).message || '操作失败')
    } finally {
      submitting.value = false
    }
  })
}
</script>

<style scoped lang="scss">
.role-operate-modal { width: 500px; }
</style>
