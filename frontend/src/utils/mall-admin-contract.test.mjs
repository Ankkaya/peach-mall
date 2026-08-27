import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const routerSource = readFileSync(new URL('../router/index.ts', import.meta.url), 'utf8')
const resourceSource = readFileSync(new URL('../views/catalog/resource.vue', import.meta.url), 'utf8')
const seedSource = readFileSync(
  new URL('../../../backend/prisma/seed.ts', import.meta.url),
  'utf8',
)

const resources = [
  'coupons',
  'coupon-exchange-codes',
  'coupon-receives',
  'balance-accounts',
  'recharge-packages',
  'recharge-activities',
  'recharge-orders',
  'reviews',
]

test('keeps all mall administration resources aligned across routes, seed, and page config', () => {
  for (const resource of resources) {
    assert.match(routerSource, new RegExp(`path: '${resource}'`))
    assert.match(seedSource, new RegExp(`\\['${resource}',`))
    assert.match(resourceSource, new RegExp(`'mall-admin-${resource}':`))
  }
})

test('keeps balance adjustment on its dedicated endpoint and permission', () => {
  assert.match(
    resourceSource,
    /'mall-admin-balance-accounts':[^\n]+createResource: 'mall-admin\/balance-adjustments'[^\n]+createPermission: 'balance:update'[^\n]+createLabel: '调整余额'/,
  )
  assert.match(seedSource, /\['balance-accounts', '调整客户余额', 'balance:update'\]/)
})

test('keeps receive and recharge order resources read-only', () => {
  for (const resource of ['coupon-receives', 'recharge-orders']) {
    assert.match(
      resourceSource,
      new RegExp(`'mall-admin-${resource}': \\{[^\\n]+canCreate: false, canEdit: false, canDelete: false`),
    )
  }
})

test('allows exchange-code creation without unsupported edit or delete actions', () => {
  assert.match(
    resourceSource,
    /'mall-admin-coupon-exchange-codes':[^\n]+createPermission: 'coupon:create'[^\n]+canEdit: false, canDelete: false/,
  )
})

test('uses PATCH and the dedicated permission for review replies', () => {
  assert.match(
    resourceSource,
    /action: 'reply'[^\n]+permission: 'review:reply'[^\n]+method: 'patch'/,
  )
  assert.match(resourceSource, /patchCatalogAction\(config\.value\.resource, row\.id, action\.action, data\)/)
  assert.match(seedSource, /\['reviews', '回复评价', 'review:reply'\]/)
})
