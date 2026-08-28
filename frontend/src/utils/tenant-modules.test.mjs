import assert from 'node:assert/strict'
import test from 'node:test'
import {
  findFirstMenuPath,
  findModuleForPath,
  getBusinessModules,
} from './tenant-modules.ts'

const menus = [
  {
    id: 1,
    code: 'module:erp',
    name: '进销存',
    type: 'menu',
    hidden: false,
    children: [
      { id: 2, code: 'erp-products', name: '进销存货品', path: '/erp/products', type: 'menu', hidden: false },
      { id: 3, code: 'erp-create', name: '新增货品', type: 'button', hidden: true },
    ],
  },
  { id: 4, code: 'legacy', name: '旧菜单', path: '/legacy', type: 'menu', hidden: false },
]

test('discovers business modules without treating legacy roots as modules', () => {
  assert.deepEqual(getBusinessModules(menus).map(menu => menu.code), ['module:erp'])
})

test('resolves the active module and its first visible route', () => {
  const modules = getBusinessModules(menus)
  assert.equal(findModuleForPath(modules, '/erp/products')?.code, 'module:erp')
  assert.equal(findFirstMenuPath(modules[0]), '/erp/products')
})
