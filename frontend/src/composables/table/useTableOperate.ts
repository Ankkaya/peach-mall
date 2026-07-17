import { ref, shallowRef, toRaw } from 'vue'
import type { Ref } from 'vue'

export type TableOperateType = 'create' | 'edit'

export interface UseTableOperateOptions<T> {
  clone?: (row: T) => T
}

function cloneRow<T>(row: T): T {
  const rawRow = toRaw(row)
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(rawRow)
    } catch {
      // Fall through for values that structuredClone cannot copy.
    }
  }
  return JSON.parse(JSON.stringify(rawRow)) as T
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
