import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const dashboardSource = readFileSync(new URL('./index.vue', import.meta.url), 'utf8')

test('bases platform health status on the readiness endpoint', () => {
  assert.match(dashboardSource, /getPlatformHealth\(\)/)
  assert.match(dashboardSource, /PostgreSQL、Redis 与 MinIO 健康检查全部通过/)
  assert.match(dashboardSource, /healthStatus\.value = healthResult\.status === 'fulfilled'/)
})

test('uses semantic local icon tokens for platform dashboard actions', () => {
  for (const icon of [
    'ion:business-outline',
    'material-symbols:receipt-long-outline',
    'material-symbols:person-outline',
    'ion:trending-up-outline',
    'material-symbols:fact-check-outline',
    'material-symbols:shield-lock-outline',
  ]) {
    assert.match(dashboardSource, new RegExp(icon.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  }
})
