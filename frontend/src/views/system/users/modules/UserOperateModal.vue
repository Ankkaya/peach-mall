<template>
  <n-modal
    v-model:show="visible"
    class="user-operate-modal"
    :title="isEdit ? '编辑用户' : '新增用户'"
    preset="card"
  >
    <n-form ref="formRef" :model="form" :rules="rules" label-width="80px">
      <n-form-item label="用户头像" path="avatarUrl">
        <div class="user-operate-modal__avatar-field">
          <button
            type="button"
            class="user-operate-modal__avatar-picker"
            :class="{ 'user-operate-modal__avatar-picker--filled': !!avatarDisplayUrl }"
            @click="avatarInputRef?.click()"
          >
            <img
              v-if="avatarDisplayUrl"
              :src="avatarDisplayUrl"
              alt="用户头像"
              class="user-operate-modal__avatar-image"
            >
            <div v-else class="user-operate-modal__avatar-placeholder">
              <n-icon size="28"><add-outline /></n-icon>
            </div>
          </button>
          <div class="user-operate-modal__avatar-actions">
            <p class="user-operate-modal__avatar-hint">支持 JPG、PNG、WEBP、GIF、AVIF</p>
            <n-button v-if="avatarDisplayUrl" text type="error" size="small" @click="clearAvatar">清空头像</n-button>
          </div>
          <input
            ref="avatarInputRef"
            class="hidden"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
            @change="handleAvatarSelected"
          >
        </div>
      </n-form-item>
      <n-form-item label="用户名" path="username">
        <n-input v-model:value="form.username" :disabled="isEdit" autocomplete="username" placeholder="请输入用户名" />
      </n-form-item>
      <n-form-item label="邮箱" path="email">
        <n-input v-model:value="form.email" autocomplete="email" placeholder="请输入邮箱" />
      </n-form-item>
      <n-form-item v-if="!isEdit" label="密码" path="password">
        <n-input v-model:value="form.password" type="password" show-password-on="click" autocomplete="new-password" placeholder="请输入密码" />
      </n-form-item>
      <n-form-item label="姓名" path="name">
        <n-input v-model:value="form.name" placeholder="请输入姓名" />
      </n-form-item>
    </n-form>
    <template #footer>
      <n-space justify="end">
        <n-button @click="visible = false">取消</n-button>
        <n-button type="primary" :loading="submitting" @click="submit">确定</n-button>
      </n-space>
    </template>
  </n-modal>

  <UserAvatarEditorModal
    v-model:show="avatarEditorVisible"
    :source-url="avatarEditorSourceUrl"
    @confirm="handleAvatarEditorConfirm"
    @cancel="avatarEditorSourceUrl = ''"
  />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import type { FormInst, FormRules } from 'naive-ui'
import { useMessage } from 'naive-ui'
import { AddOutline } from '@vicons/ionicons5'
import { createUser, updateUser } from '@/api/user'
import { uploadFile } from '@/api/file'
import UserAvatarEditorModal from '@/components/common/UserAvatarEditorModal.vue'
import { useAuthStore } from '@/store'
import type { CreateUserDto, User } from '@/types'
import type { TableOperateType } from '@/composables/table/useTableOperate'
import { resolveFileUrl } from '@/utils/file-url'

const props = defineProps<{
  show: boolean
  operateType: TableOperateType
  editingData: User | null
}>()

const emit = defineEmits<{
  'update:show': [value: boolean]
  submitted: [type: TableOperateType]
}>()

const ALLOWED_AVATAR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'])
const MAX_AVATAR_SIZE = 5 * 1024 * 1024
const message = useMessage()
const authStore = useAuthStore()
const formRef = ref<FormInst>()
const avatarInputRef = ref<HTMLInputElement | null>(null)
const submitting = ref(false)
const avatarEditorVisible = ref(false)
const avatarEditorSourceUrl = ref('')
const avatarPreviewUrl = ref('')
const pendingAvatarBlob = ref<Blob | null>(null)

const visible = computed({ get: () => props.show, set: value => emit('update:show', value) })
const isEdit = computed(() => props.operateType === 'edit')
const form = reactive<CreateUserDto>({ username: '', email: '', password: '', name: '', avatarUrl: null })
const rules: FormRules = {
  username: [
    { required: true, message: '请输入用户名', trigger: 'blur' },
    { min: 3, message: '用户名至少3位', trigger: 'blur' },
  ],
  email: [{ type: 'email', message: '请输入正确的邮箱格式', trigger: 'blur' }],
  password: [
    { required: true, message: '请输入密码', trigger: 'blur' },
    { min: 6, message: '密码至少6位', trigger: 'blur' },
  ],
}

const avatarDisplayUrl = computed(() => avatarPreviewUrl.value || (form.avatarUrl ? resolveFileUrl(form.avatarUrl) : ''))

function revokeObjectUrl(url: string) {
  if (url.startsWith('blob:')) URL.revokeObjectURL(url)
}

function clearAvatarAssets() {
  avatarEditorSourceUrl.value = ''
  revokeObjectUrl(avatarPreviewUrl.value)
  avatarPreviewUrl.value = ''
  pendingAvatarBlob.value = null
}

function resetForm() {
  clearAvatarAssets()
  Object.assign(form, { username: '', email: '', password: '', name: '', avatarUrl: null })
}

function fillForm(user: User) {
  clearAvatarAssets()
  Object.assign(form, {
    username: user.username,
    email: user.email || '',
    password: '',
    name: user.name || '',
    avatarUrl: user.avatarUrl || null,
  })
}

watch(
  () => props.show,
  show => {
    if (!show) return
    props.operateType === 'edit' && props.editingData ? fillForm(props.editingData) : resetForm()
    formRef.value?.restoreValidation()
  },
)

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('头像图片读取失败'))
    reader.onerror = () => reject(new Error('头像图片读取失败'))
    reader.readAsDataURL(file)
  })
}

async function handleAvatarSelected(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  input.value = ''

  if (!ALLOWED_AVATAR_TYPES.has(file.type)) return message.error('仅支持 JPG、PNG、WEBP、GIF、AVIF 格式图片')
  if (file.size > MAX_AVATAR_SIZE) return message.error('头像图片大小不能超过 5MB')

  try {
    avatarEditorSourceUrl.value = await readFileAsDataUrl(file)
    avatarEditorVisible.value = true
  } catch (error) {
    message.error(error instanceof Error ? error.message : '头像图片读取失败')
  }
}

function handleAvatarEditorConfirm(payload: { blob: Blob; previewUrl: string }) {
  avatarEditorSourceUrl.value = ''
  revokeObjectUrl(avatarPreviewUrl.value)
  avatarPreviewUrl.value = payload.previewUrl
  pendingAvatarBlob.value = payload.blob
  form.avatarUrl = null
}

function clearAvatar() {
  clearAvatarAssets()
  form.avatarUrl = null
}

async function uploadAvatar() {
  if (!pendingAvatarBlob.value) return form.avatarUrl || null
  const file = new File([pendingAvatarBlob.value], `avatar-${Date.now()}.png`, { type: 'image/png' })
  return (await uploadFile(file, 'users/avatars')).url
}

async function submit() {
  if (!formRef.value) return
  await formRef.value.validate(async errors => {
    if (errors) return
    submitting.value = true
    try {
      const avatarUrl = await uploadAvatar()
      if (isEdit.value && props.editingData) {
        await updateUser(props.editingData.id, { email: form.email, name: form.name, avatarUrl })
        if (props.editingData.id === authStore.user?.id) await authStore.fetchUser()
      } else {
        await createUser({ ...form, avatarUrl })
      }
      message.success(isEdit.value ? '更新成功' : '创建成功')
      emit('submitted', props.operateType)
      visible.value = false
      clearAvatarAssets()
    } catch (error) {
      message.error((error as { message?: string }).message || '操作失败')
    } finally {
      submitting.value = false
    }
  })
}

onBeforeUnmount(clearAvatarAssets)
</script>

<style scoped lang="scss">
.user-operate-modal {
  width: 500px;

  &__avatar-field {
    @apply flex items-start gap-4;
  }

  &__avatar-actions {
    @apply flex-1;
    padding-top: 92px;
  }

  &__avatar-hint {
    @apply text-xs leading-6;
    color: var(--n-text-color-3, #64748b);
  }

  &__avatar-picker {
    @apply h-28 w-28 cursor-pointer overflow-hidden p-0;
    border: 1px dashed var(--n-border-color, rgba(148, 163, 184, 0.8));
    border-radius: 22px;
    background: var(--n-color-embedded, #f8fafc);
    transition: border-color 0.2s ease, transform 0.2s ease, box-shadow 0.2s ease;

    &:hover {
      border-color: var(--n-primary-color, #2080f0);
      box-shadow: 0 12px 30px color-mix(in srgb, var(--n-primary-color, #2080f0) 18%, transparent);
      transform: translateY(-1px);
    }

    &--filled {
      border-style: solid;
      background: var(--n-color-modal, #fff);
    }
  }

  &__avatar-placeholder {
    @apply flex h-full w-full items-center justify-center;
    color: var(--n-primary-color, #2080f0);
  }

  &__avatar-image {
    @apply h-full w-full object-cover;
  }
}
</style>
