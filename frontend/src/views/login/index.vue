<template>
  <div class="min-h-screen flex items-center justify-center bg-layout transition-theme">
    <!-- 主题切换按钮 -->
    <div class="absolute top-4 right-4">
      <ThemeSchemaSwitch :theme-scheme="themeStore.themeScheme" @switch="themeStore.toggleThemeScheme" />
    </div>
    
    <div class="bg-container rounded-lg shadow-lg p-8 w-full max-w-md transition-theme">
      <h2 class="text-2xl font-bold text-center mb-8 text-base-text">Docker Demo Admin</h2>
      <n-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-placement="top"
        size="large"
        @keydown.enter.prevent="handleLogin"
      >
        <n-form-item v-if="tenantSelectionEnabled" label="租户编码" path="tenantCode">
          <n-input v-model:value="form.tenantCode" name="tenant" placeholder="请输入企业租户编码" autocomplete="organization" />
        </n-form-item>
        <n-form-item label="用户名" path="username">
          <n-input v-model:value="form.username" name="username" placeholder="请输入用户名" autocomplete="username" />
        </n-form-item>
        <n-form-item label="密码" path="password">
          <n-input
            v-model:value="form.password"
            type="password"
            name="password"
            placeholder="请输入密码"
            show-password-on="click"
            autocomplete="current-password"
          />
        </n-form-item>
        <n-form-item>
          <n-button
            type="primary"
            class="w-full"
            :loading="authStore.loading"
            @click="handleLogin"
          >
            登录
          </n-button>
        </n-form-item>
      </n-form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, reactive } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '@/store'
import { useThemeStore } from '@/store/modules/theme'
import type { FormInst, FormRules } from 'naive-ui'
import { useMessage } from 'naive-ui'
import ThemeSchemaSwitch from '@/components/common/ThemeSchemaSwitch.vue'
import { getTenantCode, setTenantCode } from '@/utils/tenant'
import { getDeploymentConfig } from '@/api/auth'

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()
const themeStore = useThemeStore()
const formRef = ref<FormInst>()
const message = useMessage()
const tenantSelectionEnabled = ref(true)

const form = reactive({
  tenantCode: getTenantCode(),
  username: '',
  password: ''
})

const rules: FormRules = {
  tenantCode: [
    { required: true, message: '请输入租户编码', trigger: 'blur' },
    { pattern: /^[a-zA-Z0-9_-]{2,64}$/, message: '租户编码格式无效', trigger: 'blur' }
  ],
  username: [
    { required: true, message: '请输入用户名', trigger: 'blur' },
    { min: 3, message: '用户名至少3位', trigger: 'blur' }
  ],
  password: [
    { required: true, message: '请输入密码', trigger: 'blur' },
    { min: 6, message: '密码至少6位', trigger: 'blur' }
  ]
}

onMounted(async () => {
  try {
    const deployment = await getDeploymentConfig()
    tenantSelectionEnabled.value = deployment.tenantSelectionEnabled
  } catch {
    // 获取失败时保持 multi 模式的安全默认值，继续要求租户 ID。
    tenantSelectionEnabled.value = true
  }
})

const handleLogin = async () => {
  if (authStore.loading) return
  if (!formRef.value) return

  await formRef.value.validate(async (errors) => {
    if (!errors) {
      if (tenantSelectionEnabled.value) {
        setTenantCode(form.tenantCode)
      }
      const success = await authStore.login(form.tenantCode, form.username, form.password)
      if (success) {
        const redirect = route.query.redirect as string || '/dashboard'
        router.push(redirect)
        message.success('登录成功')
      } else {
        message.error('登录失败')
      }
    }
  })
}
</script>
