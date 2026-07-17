<template>
  <n-modal
    v-model:show="visible"
    class="user-role-modal"
    :title="`分配角色${userName ? ` - ${userName}` : ''}`"
    preset="card"
  >
    <n-spin :show="loading">
      <n-checkbox-group v-model:value="selectedRoleIds">
        <n-space v-if="roles.length" vertical>
          <n-checkbox v-for="role in roles" :key="role.id" :value="role.id" :label="`${role.name}（${role.code}）`" />
        </n-space>
        <n-empty v-else description="暂无可分配角色" />
      </n-checkbox-group>
    </n-spin>
    <template #footer>
      <n-space justify="end">
        <n-button @click="visible = false">取消</n-button>
        <n-button type="primary" :loading="submitting" @click="submit">保存</n-button>
      </n-space>
    </template>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useMessage } from 'naive-ui'
import { assignUserRoles, getUserRoles } from '@/api/user'
import { getRoles } from '@/api/roles'
import type { Role, User } from '@/types'

const props = defineProps<{ show: boolean; user: User | null }>()
const emit = defineEmits<{ 'update:show': [value: boolean]; submitted: [] }>()
const message = useMessage()
const roles = ref<Role[]>([])
const selectedRoleIds = ref<number[]>([])
const loading = ref(false)
const submitting = ref(false)
const visible = computed({ get: () => props.show, set: value => emit('update:show', value) })
const userName = computed(() => props.user ? props.user.name || props.user.username : '')

watch(() => props.show, async show => {
  if (!show || !props.user) return
  loading.value = true
  selectedRoleIds.value = []
  try {
    const [allRoles, assignedRoles] = await Promise.all([getRoles(), getUserRoles(props.user.id)])
    roles.value = allRoles
    selectedRoleIds.value = assignedRoles.map(role => role.id)
  } catch (error) {
    message.error((error as { message?: string }).message || '获取角色信息失败')
  } finally {
    loading.value = false
  }
})

async function submit() {
  if (!props.user) return
  submitting.value = true
  try {
    await assignUserRoles(props.user.id, selectedRoleIds.value)
    message.success('角色分配成功')
    emit('submitted')
    visible.value = false
  } catch (error) {
    message.error((error as { message?: string }).message || '角色分配失败')
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped lang="scss">
.user-role-modal {
  width: 520px;
}
</style>
