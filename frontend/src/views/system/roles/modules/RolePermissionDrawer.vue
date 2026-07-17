<template>
  <n-drawer v-model:show="visible" class="role-permission-drawer" placement="right" width="620px">
    <n-drawer-content :title="`分配权限${role ? ` - ${role.name}` : ''}`" closable>
      <n-spin :show="loading">
        <n-tree
          v-if="menuTreeOptions.length"
          block-line checkable cascade default-expand-all
          :data="menuTreeOptions"
          :checked-keys="selectedMenuIds"
          @update:checked-keys="selectedMenuIds = $event.map(Number)"
        />
        <n-empty v-else description="暂无可分配菜单" />
      </n-spin>
      <template #footer>
        <n-space justify="end">
          <n-button @click="visible = false">取消</n-button>
          <n-button type="primary" :loading="submitting" @click="submit">保存</n-button>
        </n-space>
      </template>
    </n-drawer-content>
  </n-drawer>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { TreeOption } from 'naive-ui'
import { useMessage } from 'naive-ui'
import { assignRoleMenus, getRoleMenus } from '@/api/roles'
import { getMenus } from '@/api/menu'
import type { Menu, Role } from '@/types'

const props = defineProps<{ show: boolean; role: Role | null }>()
const emit = defineEmits<{ 'update:show': [value: boolean]; submitted: [] }>()
const message = useMessage()
const loading = ref(false)
const submitting = ref(false)
const menus = ref<Menu[]>([])
const selectedMenuIds = ref<number[]>([])
const visible = computed({ get: () => props.show, set: value => emit('update:show', value) })
const convertMenus = (list: Menu[]): TreeOption[] => list.map(menu => ({
  label: menu.type === 'button' && menu.permission ? `${menu.name}（${menu.permission}）` : menu.name,
  key: menu.id,
  children: menu.children?.length ? convertMenus(menu.children) : undefined,
}))
const menuTreeOptions = computed(() => convertMenus(menus.value))

watch(() => props.show, async show => {
  if (!show || !props.role) return
  loading.value = true
  selectedMenuIds.value = []
  try {
    const [allMenus, assignedMenus] = await Promise.all([getMenus(), getRoleMenus(props.role.id, 'flat')])
    menus.value = allMenus
    selectedMenuIds.value = assignedMenus.map(menu => menu.id)
  } catch (error) {
    message.error((error as { message?: string }).message || '获取权限信息失败')
  } finally {
    loading.value = false
  }
})

async function submit() {
  if (!props.role) return
  submitting.value = true
  try {
    await assignRoleMenus(props.role.id, selectedMenuIds.value)
    message.success('权限分配成功')
    emit('submitted')
    visible.value = false
  } catch (error) {
    message.error((error as { message?: string }).message || '权限分配失败')
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped lang="scss">
.role-permission-drawer { width: 620px; }
</style>
