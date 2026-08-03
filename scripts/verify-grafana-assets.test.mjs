import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import test from 'node:test'

const root = resolve(import.meta.dirname, '..')
const dashboardDir = resolve(root, 'observability/grafana/dashboards')
const dashboardFiles = [
  'platform-overview.json',
  'api-performance.json',
  'application-errors.json',
  'audit-reliability.json',
  'jobs-alerts.json',
  'infrastructure.json',
]
const expectedUids = new Map([
  ['platform-overview.json', 'platform-overview'],
  ['api-performance.json', 'api-performance'],
  ['application-errors.json', 'application-errors'],
  ['audit-reliability.json', 'audit-reliability'],
  ['jobs-alerts.json', 'jobs-alerts'],
  ['infrastructure.json', 'infrastructure'],
])
const datasourceUids = new Set(['prometheus', 'loki', 'tempo', '-- Mixed --'])

async function source(path) {
  return readFile(resolve(root, path), 'utf8')
}

async function dashboards() {
  return Promise.all(dashboardFiles.map(async (file) => ({
    file,
    raw: await readFile(resolve(dashboardDir, file), 'utf8'),
    json: JSON.parse(await readFile(resolve(dashboardDir, file), 'utf8')),
  })))
}

function walk(value, visit) {
  visit(value)
  if (Array.isArray(value)) value.forEach((item) => walk(item, visit))
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => walk(item, visit))
}

test('provisions six valid focused dashboards with stable UIDs and safe variables', async () => {
  const assets = await dashboards()
  assert.equal(new Set(assets.map(({ json }) => json.uid)).size, dashboardFiles.length)

  for (const { file, raw, json } of assets) {
    assert.equal(json.uid, expectedUids.get(file))
    assert.equal(json.schemaVersion, 41)
    assert.equal(json.editable, false)
    assert.ok(Array.isArray(json.tags) && json.tags.includes('provisioned'))
    assert.ok(Array.isArray(json.panels) && json.panels.length >= 4)
    assert.ok(json.panels.some((panel) => panel.type === 'stat'))
    assert.ok(json.panels.some((panel) => panel.type === 'timeseries'))
    assert.ok(json.panels.some((panel) => ['table', 'bargauge', 'piechart'].includes(panel.type)))

    const variables = new Set(json.templating?.list?.map(({ name }) => name))
    assert.ok(variables.has('environment'), `${file} must template environment`)
    assert.ok(variables.has('application'), `${file} must template application`)

    walk(json, (node) => {
      const uid = node?.datasource?.uid
      if (uid) assert.ok(datasourceUids.has(uid), `${file} references unknown datasource ${uid}`)
    })
    assert.doesNotMatch(raw, /(?:password|authorization|set-cookie|api[_-]?key|bearer)\s*["':=]/i)
    assert.doesNotMatch(raw, /\{[^}\n]*(?:tenant_id|user_id|username|requestId|traceId|client_ip)\s*=~?/i)
  }
})

test('application errors correlate traceId to Tempo and requestId to Loki without stream labels', async () => {
  const { raw, json } = (await dashboards()).find(({ file }) => file === 'application-errors.json')
  assert.match(raw, /traceId/)
  assert.match(raw, /requestId/)
  const urls = []
  walk(json, (node) => {
    if (node && typeof node === 'object' && typeof node.url === 'string') urls.push(node.url)
  })
  const decoded = urls.map((url) => decodeURIComponent(url)).join('\n')
  assert.match(decoded, /\/grafana\/explore\?schemaVersion=1/)
  assert.match(decoded, /"datasource":"tempo"/)
  assert.match(decoded, /trace:id/)
  assert.match(decoded, /"datasource":"loki"/)
  assert.match(raw, /\| json/)
  assert.match(decoded, /data_requestId=/)
  assert.match(decoded, /\$\{__value\.raw\}/)
})

test('audit dashboard covers reliability paths without tenant cardinality', async () => {
  const { raw } = (await dashboards()).find(({ file }) => file === 'audit-reliability.json')
  for (const signal of ['queue lag', 'retry', 'dead letter', 'PostgreSQL fallback']) {
    assert.match(raw, new RegExp(signal, 'i'))
  }
  assert.match(raw, /audit_delivery_outcomes_total/)
  assert.match(raw, /sum by \(outcome\)/)
  assert.doesNotMatch(raw, /\{[^}\n]*tenant_id\s*=~?/i)
})

test('Grafana alert rules cover every approved threshold and bounded label set', async () => {
  const rules = await source('observability/grafana/provisioning/alerting/rules.yml')
  const requiredUids = [
    'api-5xx-rate', 'api-p95-latency', 'frontend-error-spike', 'frontend-white-screen',
    'login-failure-spike', 'login-lock-spike', 'audit-dead-letter', 'audit-queue-lag',
    'job-final-failure', 'component-down', 'node-cpu-warning', 'node-cpu-critical',
    'node-memory-warning', 'node-memory-critical', 'node-disk-warning', 'node-disk-critical',
  ]
  for (const uid of requiredUids) assert.match(rules, new RegExp(`uid: ${uid}\\b`))

  assert.match(rules, /status_class="5xx"/)
  assert.match(rules, /> 0\.05/)
  assert.match(rules, />= 20/)
  assert.match(rules, /histogram_quantile\(0\.95/)
  assert.match(rules, /> 2000/)
  assert.match(rules, /uid: api-p95-latency[\s\S]*?for: 10m/)
  assert.match(rules, /uid: audit-dead-letter[\s\S]*?> 0/)
  assert.match(rules, /uid: audit-dead-letter[\s\S]*?audit_delivery_outcomes_total\{outcome="dead_letter"\}/)
  assert.doesNotMatch(rules, /audit_dead_letters_total/)
  assert.match(rules, /uid: audit-queue-lag[\s\S]*?for: 10m/)
  assert.match(rules, /uid: job-final-failure[\s\S]*?job_failures_total/)
  assert.match(rules, /uid: component-down[\s\S]*?expr: 'min by \(job\) \(up\{[\s\S]*?expression: '\$A == 0'/)
  assert.doesNotMatch(rules, /(?:tenant_id|user_id|username|requestId|traceId|client_ip)\s*=~?/)
  assert.doesNotMatch(rules, /\$\{?(?:PASSWORD|TOKEN|SECRET|API_KEY)/i)
})

test('backend contact point sends FIRING and RESOLVED with the same protected token', async () => {
  const [contactPoints, policies, production, backendController] = await Promise.all([
    source('observability/grafana/provisioning/alerting/contact-points.yml'),
    source('observability/grafana/provisioning/alerting/policies.yml'),
    source('docker-compose.observability.production.yaml'),
    source('backend/src/domains/system-logs/grafana-webhook.controller.ts'),
  ])
  assert.match(contactPoints, /disableResolveMessage: false/)
  assert.match(contactPoints, /X-Observability-Webhook-Token/)
  assert.match(contactPoints, /httpHeaderValue1: \$GRAFANA_WEBHOOK_TOKEN/)
  assert.match(policies, /receiver: platform-backend/)
  assert.match(production, /GRAFANA_WEBHOOK_TOKEN: \$\{GRAFANA_WEBHOOK_TOKEN:\?/)
  assert.match(backendController, /process\.env\.GRAFANA_WEBHOOK_TOKEN/)
  assert.match(backendController, /'FIRING'\s*\|\s*'RESOLVED'/)
})

test('system setting seed is idempotent and deep links accept only public allowlisted bases and fixed UIDs', async () => {
  const [service, seed] = await Promise.all([
    source('backend/src/domains/system-settings/system-settings.service.ts'),
    source('backend/prisma/seed.ts'),
  ])
  assert.match(service, /OBSERVABILITY_GRAFANA_DASHBOARD_UIDS/)
  assert.match(service, /GRAFANA_PUBLIC_ALLOWED_ORIGINS/)
  assert.match(service, /new URL/)
  assert.match(service, /throw new BadRequestException/)
  assert.match(seed, /key: 'observability\.grafana-links'/)
  assert.match(seed, /baseUrl: '\/grafana\/'/)
  assert.match(seed, /platformOverview: 'platform-overview'/)
  assert.match(seed, /where: \{ tenantId_key:/)
  assert.match(seed, /systemSetting\.upsert/)
  assert.doesNotMatch(seed, /GRAFANA_(?:ADMIN_PASSWORD|WEBHOOK_TOKEN)/)
})
