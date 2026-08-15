import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'

const projectRoot = resolve(import.meta.dirname, '..')
const read = path => readFileSync(resolve(projectRoot, path), 'utf8')

test('direct local Compose startup documents required MinIO credentials', () => {
  const readme = read('README.md')
  assert.match(readme, /MINIO_ROOT_USER/)
  assert.match(readme, /MINIO_ROOT_PASSWORD/)
  assert.match(readme, /--env-file \.env\.local/)
})

test('local startup scripts fail early with actionable credential guidance', () => {
  const shell = read('start-local.sh')
  const powershell = read('start-local.ps1')
  for (const variable of ['MINIO_ROOT_USER', 'MINIO_ROOT_PASSWORD']) {
    assert.match(shell, new RegExp(variable))
    assert.match(powershell, new RegExp(variable))
  }
  assert.match(shell, /\.env\.local/)
  assert.match(powershell, /\.env\.local/)
})

test('module documentation uses SystemMenu grants instead of tenant Menu rows', () => {
  const combined = `${read('README.md')}\n${read('docs/add-module.md')}`
  assert.match(combined, /SystemMenu/)
  assert.match(combined, /TenantMenuGrant/)
  assert.match(combined, /RoleMenuGrant/)
  assert.doesNotMatch(combined, /数据库 Menu 表添加|prisma\.menu\.create/)
})
