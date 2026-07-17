<template>
  <n-modal
    v-model:show="visible"
    class="user-password-modal"
    :title="`重置密码${userName ? ` - ${userName}` : ''}`"
    preset="card"
  >
    <n-form ref="formRef" :model="form" :rules="rules" label-width="96px">
      <n-form-item label="新密码" path="password">
        <n-input v-model:value="form.password" type="password" show-password-on="click" autocomplete="new-password" placeholder="请输入新密码" />
      </n-form-item>
      <n-form-item label="确认密码" path="confirmPassword">
        <n-input v-model:value="form.confirmPassword" type="password" show-password-on="click" autocomplete="new-password" placeholder="请再次输入新密码" />
      </n-form-item>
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
import { resetUserPassword } from '@/api/user'
import type { User } from '@/types'

const props = defineProps<{ show: boolean; user: User | null }>()
const emit = defineEmits<{ 'update:show': [value: boolean] }>()
const message = useMessage()
const formRef = ref<FormInst>()
const submitting = ref(false)
const form = reactive({ password: '', confirmPassword: '' })
const visible = computed({ get: () => props.show, set: value => emit('update:show', value) })
const userName = computed(() => props.user ? props.user.name || props.user.username : '')
const rules: FormRules = {
  password: [
    { required: true, message: '请输入新密码', trigger: 'blur' },
    { min: 6, message: '密码至少6位', trigger: 'blur' },
  ],
  confirmPassword: [
    { required: true, message: '请再次输入新密码', trigger: 'blur' },
    { validator: (_rule, value: string) => value === form.password, message: '两次输入的密码不一致', trigger: ['blur', 'input'] },
  ],
}

watch(() => props.show, show => {
  if (!show) return
  form.password = ''
  form.confirmPassword = ''
  formRef.value?.restoreValidation()
})

async function submit() {
  if (!formRef.value || !props.user) return
  await formRef.value.validate(async errors => {
    if (errors || !props.user) return
    submitting.value = true
    try {
      await resetUserPassword(props.user.id, { password: form.password })
      message.success('密码重置成功')
      visible.value = false
    } catch (error) {
      message.error((error as { message?: string }).message || '密码重置失败')
    } finally {
      submitting.value = false
    }
  })
}
</script>

<style scoped lang="scss">
.user-password-modal {
  width: 460px;
}
</style>
