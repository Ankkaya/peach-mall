import assert from 'node:assert/strict'
import test from 'node:test'
import { reactive } from 'vue'
import { useTableOperate } from './useTableOperate.ts'

test('opens reactive table rows for editing without a DataCloneError', () => {
  const row = reactive({
    id: 1,
    username: 'platform_admin',
    permissions: ['platform:*'],
  })
  const operate = useTableOperate()

  assert.doesNotThrow(() => operate.openEdit(row))
  assert.equal(operate.operateType.value, 'edit')
  assert.equal(operate.visible.value, true)
  assert.deepEqual(operate.editingData.value, {
    id: 1,
    username: 'platform_admin',
    permissions: ['platform:*'],
  })
  assert.notEqual(operate.editingData.value, row)
})
