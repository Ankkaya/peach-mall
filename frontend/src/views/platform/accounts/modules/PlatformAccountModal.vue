<template>
  <SmartFormContainer v-model:show="visible" :title="isEdit ? '编辑平台账号' : '新增平台账号'" :form-item-count="7" drawer-width="720">
    <n-form ref="formRef" :model="form" :rules="rules" label-width="120px">
      <n-form-item label="用户名" path="username"><n-input v-model:value="form.username" :disabled="isEdit" autocomplete="username" /></n-form-item>
      <n-form-item v-if="!isEdit" label="初始密码" path="password"><n-input v-model:value="form.password" type="password" show-password-on="click" autocomplete="new-password" /></n-form-item>
      <n-form-item label="姓名" path="name"><n-input v-model:value="form.name" /></n-form-item>
      <n-form-item label="邮箱" path="email"><n-input v-model:value="form.email" autocomplete="email" /></n-form-item>
      <n-form-item label="启用" path="isEnabled"><n-switch v-model:value="form.isEnabled" /></n-form-item>
      <n-form-item label="超级管理员" path="isSuperAdmin"><n-switch v-model:value="form.isSuperAdmin" :disabled="!canGrantSuperAdmin" /></n-form-item>
      <n-form-item label="平台权限" path="permissions"><n-select v-model:value="form.permissions" multiple filterable clearable :disabled="form.isSuperAdmin" :options="availablePermissionOptions" placeholder="请选择平台操作权限" /></n-form-item>
    </n-form>
    <template #footer><n-space justify="end"><n-button @click="visible = false">取消</n-button><n-button type="primary" :loading="submitting" @click="submit">保存</n-button></n-space></template>
  </SmartFormContainer>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { FormInst, FormRules } from 'naive-ui'
import { useMessage } from 'naive-ui'
import { createPlatformAccount, updatePlatformAccount } from '@/api/platform-accounts'
import SmartFormContainer from '@/components/common/SmartFormContainer.vue'
import { usePlatformAuthStore } from '@/store'
import type { PlatformUser } from '@/types'
import type { CreatePlatformAccountParams, UpdatePlatformAccountParams } from '@/types/api/platform.api'
import type { TableOperateType } from '@/composables/table/useTableOperate'

const props = defineProps<{ show: boolean; operateType: TableOperateType; editingData: PlatformUser | null }>()
const emit = defineEmits<{ 'update:show': [value: boolean]; submitted: [type: TableOperateType] }>()
const authStore = usePlatformAuthStore(); const message = useMessage(); const formRef = ref<FormInst>(); const submitting = ref(false)
const visible = computed({ get: () => props.show, set: value => emit('update:show', value) }); const isEdit = computed(() => props.operateType === 'edit')
const form = reactive({ username: '', password: '', name: '', email: '', isEnabled: true, isSuperAdmin: false, permissions: [] as string[] })
const permissionOptions = [
  ['租户查看','platform:tenant:view'],['租户创建','platform:tenant:create'],['租户编辑','platform:tenant:update'],['租户删除','platform:tenant:delete'],['租户功能授权','platform:tenant:permissions'],['租户管理员查看','platform:tenant:admin:view'],['租户管理员创建','platform:tenant:admin:create'],['租户管理员编辑','platform:tenant:admin:update'],['租户管理员重置密码','platform:tenant:admin:reset-password'],['平台账号查看','platform:account:view'],['平台账号创建','platform:account:create'],['平台账号编辑','platform:account:update'],['平台账号删除','platform:account:delete'],['平台账号重置密码','platform:account:reset-password'],['菜单查看','platform:menu:view'],['菜单创建','platform:menu:create'],['菜单编辑','platform:menu:update'],['菜单删除','platform:menu:delete'],['基础配置查看','platform:setting:view'],['基础配置编辑','platform:setting:update'],['套餐查看','platform:plan:view'],['套餐创建','platform:plan:create'],['套餐编辑','platform:plan:update'],['套餐删除','platform:plan:delete'],['订阅查看','platform:subscription:view'],['订阅取消','platform:subscription:cancel'],
].map(([label,value]) => ({ label, value }))
const canGrantSuperAdmin = computed(() => authStore.user?.isSuperAdmin === true)
const availablePermissionOptions = computed(() => canGrantSuperAdmin.value ? permissionOptions : permissionOptions.filter(option => new Set(authStore.user?.permissions ?? []).has(option.value)))
const rules: FormRules = { username: [{ required: true, message: '请输入用户名', trigger: 'blur' }, { min: 3, message: '用户名至少3位', trigger: 'blur' }], password: [{ required: true, message: '请输入初始密码', trigger: 'blur' }, { min: 6, message: '密码至少6位', trigger: 'blur' }], email: [{ type: 'email', message: '请输入正确的邮箱格式', trigger: 'blur' }] }
watch(() => props.show, show => { if (!show) return; Object.assign(form, props.editingData ? { username: props.editingData.username, password: '', name: props.editingData.name || '', email: props.editingData.email || '', isEnabled: props.editingData.isEnabled, isSuperAdmin: props.editingData.isSuperAdmin, permissions: [...props.editingData.permissions] } : { username: '', password: '', name: '', email: '', isEnabled: true, isSuperAdmin: false, permissions: [] }); formRef.value?.restoreValidation() })
async function submit() { if (!formRef.value) return; await formRef.value.validate(async errors => { if (errors) return; submitting.value = true; try { if (isEdit.value && props.editingData) { const payload: UpdatePlatformAccountParams = { name: form.name.trim() || null, email: form.email.trim() || null, isEnabled: form.isEnabled, isSuperAdmin: form.isSuperAdmin, permissions: form.isSuperAdmin ? [] : form.permissions }; await updatePlatformAccount(props.editingData.id, payload) } else { const payload: CreatePlatformAccountParams = { username: form.username.trim(), password: form.password, name: form.name.trim() || undefined, email: form.email.trim() || undefined, isEnabled: form.isEnabled, isSuperAdmin: form.isSuperAdmin, permissions: form.isSuperAdmin ? [] : form.permissions }; await createPlatformAccount(payload) }; message.success('平台账号已保存'); emit('submitted', props.operateType); visible.value = false } catch (error) { message.error((error as { message?: string }).message || '保存平台账号失败') } finally { submitting.value = false } }) }
</script>
