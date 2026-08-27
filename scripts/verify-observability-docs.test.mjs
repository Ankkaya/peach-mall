import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const requiredDocs = [
  'docs/observability/deployment.md',
  'docs/observability/dashboards-alerts.md',
  'docs/observability/privacy-policy.md',
  'docs/observability/audit-operations.md',
  'docs/observability/archive-restore-runbook.md',
  'docs/observability/failure-runbook.md',
  'docs/observability/capacity-planning.md',
  'docs/observability/rollback.md',
  'docs/observability/acceptance-evidence.md',
  'docs/observability/implementation-adr.md',
]

test('documents basic-by-default and every explicit full Compose topology', () => {
  const rootReadme = read('README.md')
  const deployment = read('docs/observability/deployment.md')
  const rollback = read('docs/observability/rollback.md')
  const combined = `${rootReadme}\n${deployment}\n${rollback}`
  for (const command of [
    'docker compose up -d',
    'docker compose -f docker-compose.yaml -f docker-compose.observability.yaml up -d --build',
    'docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml up -d --build',
  ]) {
    assert.ok(combined.includes(command), `missing deployment command: ${command}`)
  }
  assert.match(combined, /basic[^\n]*(?:默认|default)|(?:默认|default)[^\n]*basic/i)
  assert.match(combined, /五个服务|5 个服务|five services/i)
  assert.match(combined, /高级.*API.*404|advanced.*API.*404/i)
  assert.match(combined, /Prisma[^\n]*(?:保留|retained)|(?:保留|retained)[^\n]*Prisma/i)
})

test('rebuilds the frontend on every full-mode switch and reuses immutable images on rollback', () => {
  const commandSources = [
    'README.md',
    'observability/README.md',
    'docs/observability/deployment.md',
    'docs/observability/acceptance-evidence.md',
    'start-local.sh',
    'start-local.ps1',
  ]
  for (const path of commandSources) {
    for (const line of read(path).split(/\r?\n/)) {
      if (line.includes('docker compose') && line.includes('docker-compose.observability.yaml') && line.includes('up -d')) {
        assert.match(line, /--build\b/, `${path} full-mode command must rebuild the frontend`)
      }
    }
  }
  const rollback = read('docs/observability/rollback.md')
  assert.match(rollback, /IMAGE_TAG=.*docker compose[\s\S]*?up -d --no-build --remove-orphans/)
})

test('marks advanced observability runbooks as full-only and uses both production overlays', () => {
  const runbooks = [
    'docs/observability/archive-restore-runbook.md',
    'docs/observability/audit-operations.md',
    'docs/observability/failure-runbook.md',
    'docs/observability/dashboards-alerts.md',
    'docs/observability/capacity-planning.md',
  ]
  for (const path of runbooks) {
    const content = read(path)
    assert.match(content, /full 模式|full` 模式/, `${path} must state the full-mode prerequisite`)
    assert.match(content, /-f docker-compose\.observability\.yaml -f docker-compose\.production\.yaml -f docker-compose\.observability\.production\.yaml/, `${path} must use common and production observability overlays`)
  }
})

test('ships the complete operator documentation set without unsafe placeholders', () => {
  const documents = requiredDocs.map((path) => [path, read(path)])
  const combined = documents.map(([, content]) => content).join('\n')

  for (const [path, content] of documents) {
    assert.match(content, /^# /, `${path} needs a title`)
    assert.doesNotMatch(content, /T[B]D|T[O]DO|implement\s+later|CHANGE[_]ME|:latest(?:\s|$)/i)
  }
  assert.doesNotMatch(combined, /minioadmin|minioadmin123|admin\s*\/\s*123456/i)
})

test('documents production deployment, public addresses, secrets, migration, provisioning, and backup order', () => {
  const deployment = read('docs/observability/deployment.md')
  for (const term of ['4 vCPU', '8 GiB', '80 GiB', 'DNS', 'TLS', 'openssl rand',
    'prisma migrate deploy', 'prisma:seed', 'source map', 'provisioning', 'pg_dump',
    'https://<服务器域名>/', 'https://<服务器域名>/grafana/']) {
    assert.ok(deployment.includes(term), `deployment guide missing ${term}`)
  }
  for (const envName of ['DB_PASSWORD', 'DATABASE_URL', 'REDIS_PASSWORD', 'FILE_BASE_URL',
    'FILE_PROXY_SIGNING_SECRET',
    'JWT_SECRET', 'JWT_REFRESH_SECRET', 'TENANCY_MODE', 'MINIO_ROOT_USER',
    'MINIO_ROOT_PASSWORD', 'MINIO_ACCESS_KEY', 'MINIO_SECRET_KEY', 'MINIO_BUCKET_NAME',
    'OTEL_ENABLED', 'OTEL_EXPORTER_OTLP_ENDPOINT', 'INTERNAL_METRICS_TOKEN',
    'GRAFANA_WEBHOOK_TOKEN', 'GRAFANA_ADMIN_USER', 'GRAFANA_ADMIN_PASSWORD',
    'GRAFANA_DOMAIN', 'PUBLIC_BASE_URL', 'FARO_ALLOWED_ORIGINS', 'CORS_ORIGINS']) {
    assert.match(deployment, new RegExp(`\\b${envName}\\b`), `deployment guide missing ${envName}`)
  }
  assert.match(deployment, /permission.*compatib|兼容权限.*移除/is)
  assert.match(deployment, /Grafana OSS.*免费.*服务器.*存储.*流量.*运维.*成本/is)
})

test('covers each required incident and operating workflow with commands and decision points', () => {
  const failure = read('docs/observability/failure-runbook.md')
  for (const term of ['queue backlog', 'dead letter', 'Redis', 'PostgreSQL', 'MinIO', 'Grafana',
    'disk pressure', 'high cardinality', 'credential rotation', 'privacy incident']) {
    assert.match(failure, new RegExp(term, 'i'), `failure runbook missing ${term}`)
  }

  const archive = read('docs/observability/archive-restore-runbook.md')
  for (const term of ['verification failure', 'staging restore', 'stage', 'merge', 'SHA-256']) {
    assert.match(archive, new RegExp(term, 'i'), `archive runbook missing ${term}`)
  }

  const audit = read('docs/observability/audit-operations.md')
  assert.match(audit, /alert acknowledgement|告警确认/i)
  assert.match(audit, /permission.*compatib|兼容权限/is)

  const dashboards = read('docs/observability/dashboards-alerts.md')
  assert.match(dashboards, /owner|责任人/i)
  assert.match(dashboards, /FIRING.*RESOLVED/is)
})

test('records retention, measurements, thresholds, off-host triggers, and non-destructive Task 1-16 rollback', () => {
  const capacity = read('docs/observability/capacity-planning.md')
  for (const period of ['180 days', '30 days', '90 days', 'one year', '14 days', '7 days']) {
    assert.ok(capacity.includes(period), `capacity guide missing ${period}`)
  }
  assert.match(capacity, /du\s+-|pg_total_relation_size|prometheus_tsdb_storage_blocks_bytes/i)
  assert.match(capacity, /70%.*80%.*90%/s)
  assert.match(capacity, /off-host|外置/i)

  const rollback = read('docs/observability/rollback.md')
  for (let task = 1; task <= 16; task += 1) {
    assert.match(rollback, new RegExp(`Task ${task}(?:\\D|$)`), `rollback missing Task ${task}`)
  }
  assert.match(rollback, /不得.*(?:drop|删除).*列.*表/is)
  assert.match(rollback, /不得.*删除.*归档/is)
})

test('records dated acceptance truthfully and maps every design section to evidence or a deviation', () => {
  const evidence = read('docs/observability/acceptance-evidence.md')
  assert.ok(evidence.includes('2026-07-31'))
  assert.match(evidence, /静态.*PASS.*单元.*PASS.*构建.*PASS/is)
  for (const pending of ['PostgreSQL migration', 'seed', 'Docker restart', 'provisioning',
    'FIRING + RESOLVED', 'archive roundtrip', 'privacy runtime', 'k6']) {
    const escaped = pending.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    assert.match(evidence, new RegExp(`${escaped}.*(?:PENDING|SKIPPED)`, 'is'), `evidence must mark ${pending} pending/skipped`)
  }
  assert.match(evidence, /部署机补验命令/)

  const adr = read('docs/observability/implementation-adr.md')
  for (let section = 1; section <= 22; section += 1) {
    assert.match(adr, new RegExp(`设计 §${section}(?:\\D|$)`), `ADR missing design section ${section}`)
  }
  assert.match(adr, /未验证|偏差/)
})

test('links operations guides and extends the new-module observability contract', () => {
  const rootReadme = read('README.md')
  for (const path of requiredDocs.slice(0, 8)) assert.ok(rootReadme.includes(path))

  const moduleGuide = read('docs/add-module.md')
  for (const term of ['@Audit', 'MetricsService', 'trace', '敏感字段', 'dead letter']) {
    assert.match(moduleGuide, new RegExp(term, 'i'), `module guide missing ${term}`)
  }
})
