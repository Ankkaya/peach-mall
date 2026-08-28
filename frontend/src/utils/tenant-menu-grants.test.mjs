import assert from 'node:assert/strict'
import test from 'node:test'
import {
  collectGrantedMenuIds,
  formatTenantMenuGrantLabel,
  getTenantMenuGrantUpdateActions,
} from './tenant-menu-grants.ts'

const menus = [
  {
    id: 1,
    name: 'System',
    isTenantGranted: true,
    type: 'menu',
    children: [
      {
        id: 2,
        name: 'Users',
        isTenantGranted: false,
        type: 'menu',
        children: [
          {
            id: 3,
            name: 'Create user',
            permission: 'system:user:create',
            isTenantGranted: true,
            type: 'button',
          },
        ],
      },
    ],
  },
]

test('collects granted menu ids from nested tenant menu grant trees', () => {
  assert.deepEqual(collectGrantedMenuIds(menus), [1, 3])
})

test('includes permission code in button grant labels', () => {
  assert.equal(formatTenantMenuGrantLabel(menus[0].children[0].children[0]), '【权限】Create user (system:user:create)')
  assert.equal(formatTenantMenuGrantLabel(menus[0]), '【功能】System')
  assert.equal(formatTenantMenuGrantLabel({ ...menus[0], code: 'module:system' }), '【模块】System')
})

test('describes tenant feature grant cleanup actions', () => {
  assert.deepEqual(getTenantMenuGrantUpdateActions(), [
    '更新租户可用功能和按钮权限范围',
    '自动补齐已选菜单所需的父级菜单',
    '从租户角色中移除已撤回的菜单权限',
  ])
})
