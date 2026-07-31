<template>
  <n-drawer class="tenant-admin-drawer" :show="show" placement="right" width="60%" @update:show="emit('update:show', $event)">
    <n-drawer-content :title="`管理员账号${tenantName ? ` - ${tenantName}` : ''}`" closable>
      <BaseTable
        :result="adminTable"
        show-create
        create-label="新增管理员"
        create-permission="platform:tenant:admin:create"
        :permission-checker="authStore.hasPermission"
        @create="openCreate"
      />
    </n-drawer-content>
  </n-drawer>

  <n-modal
    v-model:show="formVisible"
    preset="card"
    :title="editingId ? '编辑租户管理员' : '新增租户管理员'"
    :style="formModalStyle"
  >
    <n-form ref="formRef" :model="form" :rules="rules" label-width="100px">
      <n-form-item label="用户名" path="username">
        <n-input v-model:value="form.username" :disabled="!!editingId" autocomplete="username" />
      </n-form-item>
      <n-form-item v-if="!editingId" label="初始密码" path="password">
        <n-input v-model:value="form.password" type="password" show-password-on="click" autocomplete="new-password" />
      </n-form-item>
      <n-form-item label="姓名" path="name"><n-input v-model:value="form.name" /></n-form-item>
      <n-form-item label="邮箱" path="email"><n-input v-model:value="form.email" autocomplete="email" /></n-form-item>
      <n-form-item v-if="editingId" label="启用" path="isEnabled"><n-switch v-model:value="form.isEnabled" /></n-form-item>
    </n-form>
    <template #footer>
      <n-space justify="end">
        <n-button @click="formVisible = false">取消</n-button>
        <n-button type="primary" :loading="submitting" @click="submitForm">保存</n-button>
      </n-space>
    </template>
  </n-modal>

  <n-modal
    v-model:show="passwordVisible"
    preset="card"
    title="重置租户管理员密码"
    :style="passwordModalStyle"
  >
    <n-form ref="passwordFormRef" :model="passwordForm" :rules="passwordRules" label-width="90px">
      <n-form-item label="新密码" path="password">
        <n-input v-model:value="passwordForm.password" type="password" show-password-on="click" autocomplete="new-password" />
      </n-form-item>
    </n-form>
    <template #footer>
      <n-space justify="end">
        <n-button @click="passwordVisible = false">取消</n-button>
        <n-button type="primary" :loading="submitting" @click="submitPassword">确认重置</n-button>
      </n-space>
    </template>
  </n-modal>
</template>

<script setup lang="ts">
import { h, reactive, ref, watch, type VNode } from 'vue'
import type { DataTableColumns, FormInst, FormRules } from 'naive-ui'
import { NButton, NSpace, NSwitch, useMessage } from 'naive-ui'
import dayjs from 'dayjs'
import {
  createTenantAdmin,
  getTenantAdmins,
  resetTenantAdminPassword,
  updateTenantAdmin,
} from '@/api/platform-accounts'
import BaseTable from '@/components/base/table/index.vue'
import { useTable } from '@/composables/table/useTable'
import { usePlatformAuthStore } from '@/store'
import type {
  CreateTenantAdminParams,
  TenantAdminAccount,
  UpdateTenantAdminParams,
} from '@/types/api/platform.api'
import { autoFitTableColumns, createActionColumn, createIndexColumn } from '@/utils/table'

const props = defineProps<{ show: boolean; tenantId?: number; tenantName?: string }>()
const emit = defineEmits<{ 'update:show': [value: boolean] }>()
const authStore = usePlatformAuthStore()
const message = useMessage()
const submitting = ref(false)
const statusUpdatingId = ref<number>()
const formVisible = ref(false)
const passwordVisible = ref(false)
const editingId = ref<number>()
const passwordTargetId = ref<number>()
const formRef = ref<FormInst>()
const passwordFormRef = ref<FormInst>()
const form = reactive({ username: '', password: '', name: '', email: '', isEnabled: true })
const passwordForm = reactive({ password: '' })
const formModalStyle = { width: '560px', maxWidth: 'calc(100vw - 32px)' }
const passwordModalStyle = { width: '480px', maxWidth: 'calc(100vw - 32px)' }

const rules: FormRules = {
  username: [{ required: true, message: '请输入用户名', trigger: 'blur' }, { min: 3, message: '用户名至少3位', trigger: 'blur' }],
  password: [{ required: true, message: '请输入初始密码', trigger: 'blur' }, { min: 6, message: '密码至少6位', trigger: 'blur' }],
  email: [{ type: 'email', message: '请输入正确的邮箱格式', trigger: 'blur' }],
}
const passwordRules: FormRules = {
  password: [{ required: true, message: '请输入新密码', trigger: 'blur' }, { min: 6, message: '密码至少6位', trigger: 'blur' }],
}

const columns: DataTableColumns<TenantAdminAccount> = autoFitTableColumns([
  createIndexColumn<TenantAdminAccount>(),
  { title: '用户名', key: 'username' },
  { title: '姓名', key: 'name', render: row => row.name || '-' },
  { title: '邮箱', key: 'email', render: row => row.email || '-' },
  {
    title: '状态',
    key: 'isEnabled',
    render: row => h(NSwitch, {
      value: row.isEnabled,
      loading: statusUpdatingId.value === row.id,
      disabled: !authStore.hasPermission('platform:tenant:admin:update') || statusUpdatingId.value !== undefined,
      'onUpdate:value': value => void toggleEnabled(row, value),
    }, {
      checked: () => '启用',
      unchecked: () => '停用',
    }),
  },
  { title: '创建时间', key: 'createdAt', render: row => dayjs(row.createdAt).format('YYYY-MM-DD HH:mm:ss') },
  createActionColumn<TenantAdminAccount>({
    title: '操作', key: 'actions', render: row => {
      const actions: VNode[] = []
      if (authStore.hasPermission('platform:tenant:admin:update')) {
        actions.push(h(NButton, { text: true, type: 'primary', onClick: () => openEdit(row) }, { default: () => '编辑' }))
      }
      if (authStore.hasPermission('platform:tenant:admin:reset-password')) {
        actions.push(h(NButton, { text: true, type: 'warning', onClick: () => openPassword(row) }, { default: () => '重置密码' }))
      }
      return actions.length ? h(NSpace, null, { default: () => actions }) : '-'
    },
  }, 2),
])

const adminTable = useTable<TenantAdminAccount, Record<string, never>>({
  key: 'platform-tenant-admins',
  mode: 'list',
  initialQuery: {},
  columns,
  rowKey: 'id',
  immediate: false,
  fetch: () => props.tenantId ? getTenantAdmins(props.tenantId) : Promise.resolve([]),
  onError: error => message.error((error as { message?: string }).message || '获取租户管理员失败'),
})

const resetForm = () => Object.assign(form, { username: '', password: '', name: '', email: '', isEnabled: true })
const openCreate = () => { editingId.value = undefined; resetForm(); formVisible.value = true }
const openEdit = (row: TenantAdminAccount) => {
  editingId.value = row.id
  Object.assign(form, { username: row.username, password: '', name: row.name || '', email: row.email || '', isEnabled: row.isEnabled })
  formVisible.value = true
}
const submitForm = async () => {
  if (!formRef.value || !props.tenantId) return
  await formRef.value.validate(async errors => {
    if (errors) return
    submitting.value = true
    try {
      if (editingId.value) {
        const payload: UpdateTenantAdminParams = { name: form.name.trim() || null, email: form.email.trim() || null, isEnabled: form.isEnabled }
        await updateTenantAdmin(props.tenantId!, editingId.value, payload)
      } else {
        const payload: CreateTenantAdminParams = { username: form.username.trim(), password: form.password, name: form.name.trim() || undefined, email: form.email.trim() || undefined }
        await createTenantAdmin(props.tenantId!, payload)
      }
      message.success('租户管理员已保存')
      formVisible.value = false
      await adminTable.getData()
    } catch (error) { message.error((error as { message?: string }).message || '保存租户管理员失败') }
    finally { submitting.value = false }
  })
}
const toggleEnabled = async (row: TenantAdminAccount, isEnabled: boolean) => {
  if (!props.tenantId || statusUpdatingId.value !== undefined) return
  statusUpdatingId.value = row.id
  try {
    await updateTenantAdmin(props.tenantId, row.id, { isEnabled })
    message.success(isEnabled ? '账号已启用' : '账号已停用')
    await adminTable.getData()
  } catch (error) {
    message.error((error as { message?: string }).message || '更新账号状态失败')
  } finally {
    statusUpdatingId.value = undefined
  }
}
const openPassword = (row: TenantAdminAccount) => { passwordTargetId.value = row.id; passwordForm.password = ''; passwordVisible.value = true }
const submitPassword = async () => {
  if (!passwordFormRef.value || !props.tenantId || !passwordTargetId.value) return
  await passwordFormRef.value.validate(async errors => {
    if (errors) return
    submitting.value = true
    try { await resetTenantAdminPassword(props.tenantId!, passwordTargetId.value!, passwordForm.password); message.success('密码已重置，原会话已失效'); passwordVisible.value = false }
    catch (error) { message.error((error as { message?: string }).message || '重置密码失败') }
    finally { submitting.value = false }
  })
}

watch(() => [props.show, props.tenantId] as const, ([visible]) => {
  if (visible) void adminTable.getData()
  else adminTable.data.value = []
})
</script>

<style scoped lang="scss">
.tenant-admin-drawer { width: 60%; }
</style>
