import { ref, shallowRef } from 'vue'
import type { Ref } from 'vue'

export type TableOperateType = 'create' | 'edit'

export interface UseTableOperateOptions<T> {
  clone?: (row: T) => T
}

function cloneRow<T>(row: T): T {
  if (typeof structuredClone === 'function') return structuredClone(row)
  return JSON.parse(JSON.stringify(row)) as T
}

/** Manages create/edit UI state without knowing about APIs or table refresh rules. */
export function useTableOperate<T>(options: UseTableOperateOptions<T> = {}) {
  const visible = ref(false)
  const operateType = shallowRef<TableOperateType>('create')
  const editingData = shallowRef<T | null>(null) as Ref<T | null>

  function openCreate() {
    operateType.value = 'create'
    editingData.value = null
    visible.value = true
  }

  function openEdit(row: T) {
    operateType.value = 'edit'
    editingData.value = (options.clone ?? cloneRow)(row)
    visible.value = true
  }

  function close() {
    visible.value = false
  }

  return {
    visible,
    operateType,
    editingData,
    openCreate,
    openEdit,
    close,
  }
}
