import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'

const projectRoot = resolve(import.meta.dirname, '..')
const read = path => readFileSync(resolve(projectRoot, path), 'utf8')

test('backend and frontend images use immutable deployment tags', () => {
  const compose = read('docker-compose.yaml')
  assert.match(compose, /image:\s*platform-backend:\$\{IMAGE_TAG:-local\}/)
  assert.match(compose, /image:\s*platform-frontend:\$\{IMAGE_TAG:-local\}/)
})

test('deployment state stays outside version control', () => {
  assert.match(read('.gitignore'), /^\.deploy\/$/m)
})

test('production deployment records state only after health and restores previous images', () => {
  const path = resolve(projectRoot, 'scripts/deploy-production.sh')
  assert.equal(existsSync(path), true)
  const script = read('scripts/deploy-production.sh')
  assert.match(script, /previous_tag=.*current-release/)
  assert.match(script, /compose_for_tag .* build backend frontend/)
  assert.match(script, /prisma migrate deploy/)
  assert.match(script, /--no-build --no-deps backend frontend/)
  assert.ok(script.lastIndexOf('wait_for_health') < script.lastIndexOf('write_state "$state_file"'))
  assert.doesNotMatch(script, /down\s+-v|down\s+--volumes/)
})

test('manual rollback validates images and never rebuilds or deletes dependencies', () => {
  const path = resolve(projectRoot, 'scripts/rollback-production.sh')
  assert.equal(existsSync(path), true)
  const script = read('scripts/rollback-production.sh')
  assert.match(script, /docker image inspect/)
  assert.match(script, /--no-build --no-deps backend frontend/)
  assert.match(script, /wait_for_health/)
  assert.doesNotMatch(script, /^\s*(?:docker compose|compose_for_tag)[^\n]*\sbuild\s/m)
  assert.doesNotMatch(script, /down\s+-v|down\s+--volumes/)
})

test('production deployment is manual and delegates to the checked-in release script', () => {
  const workflow = read('.github/workflows/deploy-production.yml')
  assert.doesNotMatch(workflow, /^\s+push:\s*$/m)
  assert.match(workflow, /^\s+workflow_dispatch:\s*$/m)
  assert.match(workflow, /deploy_ref:[\s\S]*?default:\s*main/)
  assert.match(workflow, /DEPLOY_REF:\s*\$\{\{\s*inputs\.deploy_ref\s*\}\}/)
  assert.match(workflow, /git show .*scripts\/deploy-production\.sh.*\.deploy\/deploy-production\.sh/)
  assert.match(workflow, /bash \.deploy\/deploy-production\.sh/)
  assert.doesNotMatch(workflow, /docker tag .*BACKUP_TAG/)
})

test('CI applies migrations and runs PostgreSQL tenant isolation explicitly', () => {
  const workflow = read('.github/workflows/ci.yml')
  assert.match(workflow, /pnpm prisma migrate deploy/)
  assert.doesNotMatch(workflow, /prisma db push/)
  assert.match(workflow, /tenant-isolation\.integration\.spec\.ts/)
  assert.match(workflow, /CI:\s*"true"/)

  const backendManifest = JSON.parse(read('backend/package.json'))
  assert.equal(
    backendManifest.scripts['test:tenant-isolation'],
    'jest --runInBand src/infrastructure/prisma/tenant-isolation.integration.spec.ts',
  )
})
