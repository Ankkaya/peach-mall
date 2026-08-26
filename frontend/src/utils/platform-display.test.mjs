import assert from 'node:assert/strict'
import test from 'node:test'
import { auditModuleOptions, getAuditModuleLabel } from './platform-display.ts'

test('shows Chinese audit module options without duplicate legacy entries', () => {
  assert.deepEqual(auditModuleOptions, [
    { label: '平台账号', value: 'platform-accounts' },
    { label: '租户管理', value: 'saas-tenants' },
    { label: '租户管理员', value: 'tenant-admins' },
    { label: '跨租户数据访问', value: 'tenant-bypass' },
    { label: '系统菜单', value: 'system-menus' },
    { label: '平台日志', value: 'platform-logs' },
    { label: '登录安全', value: 'platform-login-security' },
  ])
})

test('translates current and legacy audit module codes', () => {
  assert.equal(getAuditModuleLabel('tenant'), '租户管理')
  assert.equal(getAuditModuleLabel('saas-tenants'), '租户管理')
  assert.equal(getAuditModuleLabel('system-menus'), '系统菜单')
  assert.equal(getAuditModuleLabel('saas-menus'), '系统菜单')
  assert.equal(getAuditModuleLabel('tenant-admins'), '租户管理员')
})
