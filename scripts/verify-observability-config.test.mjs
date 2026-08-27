import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'

const projectRoot = resolve(import.meta.dirname, '..')
const read = (path) => readFileSync(resolve(projectRoot, path), 'utf8')
const core = () => read('docker-compose.yaml')
const observability = () => read('docker-compose.observability.yaml')
const production = () => read('docker-compose.production.yaml')
const staging = () => read('docker-compose.staging.yaml')
const observabilityProduction = () => read('docker-compose.observability.production.yaml')
const observabilityStaging = () => read('docker-compose.observability.staging.yaml')

const composeEnvironment = {
  ...process.env,
  DB_PASSWORD: 'test-database-password',
  DATABASE_URL: 'postgresql://postgres:test-database-password@db:5432/platform_db?schema=public',
  REDIS_PASSWORD: 'test-redis-password',
  FILE_BASE_URL: 'https://admin.example.test',
  FILE_PROXY_SIGNING_SECRET: 'test-file-proxy-secret-at-least-thirty-two',
  JWT_SECRET: 'test-jwt-secret-at-least-thirty-two-characters',
  JWT_REFRESH_SECRET: 'different-refresh-secret-at-least-thirty-two',
  MINIO_ROOT_USER: 'test-minio-root',
  MINIO_ROOT_PASSWORD: 'test-minio-root-password',
  MINIO_ACCESS_KEY: 'test-minio-access',
  MINIO_SECRET_KEY: 'test-minio-secret',
  INTERNAL_METRICS_TOKEN: 'test-metrics-token-at-least-thirty-two-characters',
  GRAFANA_WEBHOOK_TOKEN: 'test-webhook-token-at-least-thirty-two-characters',
  LOG_EXPORT_DOWNLOAD_SECRET: 'test-export-secret-at-least-thirty-two-characters',
  GRAFANA_ADMIN_USER: 'observability-admin',
  GRAFANA_ADMIN_PASSWORD: 'test-grafana-password',
  GRAFANA_DOMAIN: 'admin.example.test',
  PUBLIC_BASE_URL: 'https://admin.example.test',
  FARO_ALLOWED_ORIGINS: 'https://admin.example.test',
  CORS_ORIGINS: 'https://admin.example.test',
}

function composeResult(files, extraArgs = ['config']) {
  const args = ['compose', ...files.flatMap((file) => ['-f', file]), ...extraArgs]
  return spawnSync('docker', args, {
    cwd: projectRoot,
    env: composeEnvironment,
    encoding: 'utf8',
  })
}

function composeServices(files) {
  const result = composeResult(files, ['config', '--services'])
  assert.equal(result.status, 0, result.stderr || result.stdout)
  return result.stdout.trim().split(/\r?\n/).filter(Boolean).sort()
}

const dockerComposeAvailable = composeResult([], ['version']).status === 0

function serviceBlock(yaml, service) {
  return yaml.match(new RegExp(`^  ${service}:\\n([\\s\\S]*?)(?=^  [a-z][a-z0-9-]*:|^volumes:|^networks:)`, 'm'))?.[1] ?? ''
}

function declaredServices(yaml) {
  const services = yaml.match(/^services:\s*\n([\s\S]*?)(?=^volumes:|^networks:|(?![\s\S]))/m)?.[1] ?? ''
  return [...services.matchAll(/^  ([a-z][a-z0-9-]*):\s*$/gm)].map((match) => match[1])
}

test('source files declare five core services and nine optional services', () => {
  assert.deepEqual(declaredServices(core()).sort(), ['backend', 'db', 'frontend', 'minio', 'redis'])
  const optional = declaredServices(observability()).filter((service) => !['backend', 'db', 'frontend', 'minio', 'redis'].includes(service))
  assert.deepEqual(optional.sort(), [
    'alloy', 'cadvisor', 'grafana', 'loki', 'node-exporter', 'postgres-exporter',
    'prometheus', 'redis-exporter', 'tempo',
  ])
})

test('core has exactly five services and the optional overlay restores all fourteen', (context) => {
  if (!dockerComposeAvailable) return context.skip('Docker Compose is not available')
  assert.deepEqual(composeServices(['docker-compose.yaml']), [
    'backend', 'db', 'frontend', 'minio', 'redis',
  ])
  assert.deepEqual(composeServices(['docker-compose.yaml', 'docker-compose.observability.yaml']), [
    'alloy', 'backend', 'cadvisor', 'db', 'frontend', 'grafana', 'loki', 'minio',
    'node-exporter', 'postgres-exporter', 'prometheus', 'redis', 'redis-exporter', 'tempo',
  ])
})

test('every core and full environment Compose combination renders', (context) => {
  if (!dockerComposeAvailable) return context.skip('Docker Compose is not available')
  const combinations = [
    ['docker-compose.yaml', 'docker-compose.production.yaml'],
    ['docker-compose.yaml', 'docker-compose.observability.yaml', 'docker-compose.production.yaml', 'docker-compose.observability.production.yaml'],
    ['docker-compose.yaml', 'docker-compose.staging.yaml'],
    ['docker-compose.yaml', 'docker-compose.observability.yaml', 'docker-compose.staging.yaml', 'docker-compose.observability.staging.yaml'],
  ]
  for (const files of combinations) {
    const result = composeResult(files)
    assert.equal(result.status, 0, `${files.join(' + ')}\n${result.stderr || result.stdout}`)
  }
})

test('pins reviewed OSS images and keeps optional ports internal', () => {
  const yaml = observability()
  const images = [
    'grafana/grafana:12.0.2', 'grafana/loki:3.5.1', 'grafana/tempo:2.8.1',
    'grafana/alloy:v1.9.1', 'prom/prometheus:v3.4.1',
    'prometheuscommunity/postgres-exporter:v0.17.1', 'oliver006/redis_exporter:v1.74.0',
    'prom/node-exporter:v1.9.1', 'gcr.io/cadvisor/cadvisor:v0.52.1',
  ]
  for (const image of images) assert.match(yaml, new RegExp(`image: ${image.replaceAll('.', '\\.')}`))
  assert.match(yaml, /observability-net:\s*\n\s+internal: true/)

  for (const service of ['grafana', 'loki', 'tempo', 'prometheus', 'alloy', 'postgres-exporter', 'redis-exporter', 'node-exporter', 'cadvisor']) {
    const block = serviceBlock(yaml, service)
    assert.ok(block, `missing ${service}`)
    assert.doesNotMatch(block, /^\s+ports:/m, `${service} must not publish host ports`)
    assert.match(block, /^\s+expose:/m, `${service} needs an internal listener`)
    assert.match(block, /^\s+healthcheck:/m, `${service} needs a healthcheck`)
    assert.match(block, /^\s+deploy:\s*\n\s+resources:\s*\n\s+limits:\s*\n\s+memory:/m, `${service} needs a memory limit`)
    assert.match(block, /^\s+logging:\s*\n\s+driver: "json-file"/m, `${service} needs bounded logs`)
    assert.match(block, /^\s+networks:[\s\S]*?^\s+- observability-net/m, `${service} must use the internal network`)
  }
  assert.doesNotMatch(core(), /image: (?:grafana|prom\/|prometheuscommunity|oliver006|gcr\.io\/cadvisor)/)
  assert.doesNotMatch(core(), /observability-net/)
  assert.doesNotMatch(core(), /minioadmin/)
})

test('image-native validation uses the pinned Tempo boolean verify flag', () => {
  const verifier = read('scripts/verify-observability-config.sh')
  assert.match(verifier, /grafana\/tempo:2\.8\.1[\s\\]*-config\.file=\/etc\/tempo\/config\.yaml -config\.verify=true/)
  assert.doesNotMatch(verifier, /-config\.verify(?:\s|$)/m)
})

test('persists telemetry stores and enforces approved retention', () => {
  const yaml = observability()
  for (const volume of ['grafana-data', 'loki-data', 'tempo-data', 'prometheus-data', 'alloy-data']) {
    assert.match(yaml, new RegExp(`^  ${volume}:`, 'm'))
  }
  assert.match(read('observability/loki/config.yaml'), /retention_period:\s*336h/)
  assert.match(read('observability/tempo/config.yaml'), /block_retention:\s*168h/)
  assert.match(yaml, /--storage\.tsdb\.retention\.time=30d/)
})

test('connects OTLP, Faro, logs, traces, metrics, and infrastructure scrapes', () => {
  const alloy = read('observability/alloy/config.alloy')
  assert.match(alloy, /otelcol\.receiver\.otlp/)
  assert.match(alloy, /faro\.receiver/)
  assert.match(alloy, /loki\.write/)
  assert.match(alloy, /otelcol\.exporter\.otlp.*tempo/s)
  assert.match(alloy, /prometheus\.remote_write/)
  assert.match(alloy, /discovery\.docker/)
  const prometheus = read('observability/prometheus/prometheus.yml')
  for (const job of ['backend', 'alloy', 'postgres', 'redis', 'minio', 'node', 'cadvisor']) {
    assert.match(prometheus, new RegExp(`job_name: ${job}`))
  }
  assert.match(prometheus, /metrics_path: \/internal\/metrics/)
})

test('provisions authenticated subpath Grafana with local data sources', () => {
  const yaml = observability()
  assert.match(yaml, /GF_AUTH_ANONYMOUS_ENABLED: "false"/)
  assert.match(yaml, /GF_SERVER_ROOT_URL: .*\/grafana\//)
  assert.match(yaml, /GF_SERVER_SERVE_FROM_SUB_PATH: "true"/)
  const datasources = read('observability/grafana/provisioning/datasources/datasources.yml')
  for (const target of ['http://prometheus:9090', 'http://loki:3100', 'http://tempo:3200']) {
    assert.match(datasources, new RegExp(target.replaceAll('/', '\\/')))
  }
})

test('Faro Origin map is empty in basic and exact-match validated in full', () => {
  const directory = mkdtempSync(join(tmpdir(), 'faro-origin-map-'))
  const output = join(directory, 'map.conf')
  const script = resolve(projectRoot, 'frontend/docker-entrypoint.d/40-faro-origin-map.sh')
  try {
    execFileSync('sh', [script], { env: { ...process.env, OBSERVABILITY_MODE: 'basic', FARO_ORIGIN_MAP_OUTPUT: output } })
    assert.equal(readFileSync(output, 'utf8'), 'map $http_origin $faro_allowed_origin {\n    default "";\n}\n')

    execFileSync('sh', [script], {
      env: { ...process.env, OBSERVABILITY_MODE: 'full', FARO_ALLOWED_ORIGINS: 'https://admin.example.com,http://127.0.0.1:8080', FARO_ORIGIN_MAP_OUTPUT: output },
    })
    assert.match(readFileSync(output, 'utf8'), /"https:\/\/admin\.example\.com" "https:\/\/admin\.example\.com";/)
    const rejected = spawnSync('sh', [script], {
      env: { ...process.env, OBSERVABILITY_MODE: 'full', FARO_ALLOWED_ORIGINS: 'https://admin.example.com; include /tmp/injected.conf', FARO_ORIGIN_MAP_OUTPUT: output },
    })
    assert.notEqual(rejected.status, 0)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('generates basic 404 locations and DNS-safe full proxies', () => {
  const directory = mkdtempSync(join(tmpdir(), 'observability-locations-'))
  const output = join(directory, 'locations.conf')
  const script = resolve(projectRoot, 'frontend/docker-entrypoint.d/50-observability-locations.sh')
  try {
    execFileSync('sh', [script], { env: { ...process.env, OBSERVABILITY_MODE: 'basic', OBSERVABILITY_LOCATIONS_OUTPUT: output } })
    const basic = readFileSync(output, 'utf8')
    assert.equal((basic.match(/return 404;/g) ?? []).length, 3)
    assert.doesNotMatch(basic, /grafana:3000|alloy:12347/)

    execFileSync('sh', [script], { env: { ...process.env, OBSERVABILITY_MODE: 'full', OBSERVABILITY_LOCATIONS_OUTPUT: output } })
    const full = readFileSync(output, 'utf8')
    assert.match(full, /resolver 127\.0\.0\.11 valid=10s ipv6=off;/)
    assert.match(full, /set \$grafana_upstream http:\/\/grafana:3000;/)
    assert.match(full, /set \$alloy_faro_upstream http:\/\/alloy:12347;/)
    assert.match(full, /client_max_body_size 32k;/)
    assert.match(full, /limit_except POST OPTIONS/)
    assert.match(full, /if \(\$faro_allowed_origin = ""\)/)
    assert.doesNotMatch(full, /Access-Control-Allow-Origin \$http_origin/)

    const invalid = spawnSync('sh', [script], { env: { ...process.env, OBSERVABILITY_MODE: 'enabled', OBSERVABILITY_LOCATIONS_OUTPUT: output } })
    assert.notEqual(invalid.status, 0)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('Nginx includes generated locations and has no static optional upstream', () => {
  const nginx = read('frontend/nginx.conf')
  assert.match(nginx, /log_format\s+privacy_safe[^;]*\$uri[^;]*;/s)
  assert.doesNotMatch(nginx.match(/log_format\s+privacy_safe[^;]*;/s)?.[0] ?? '', /\$(?:request|request_uri)\b/)
  assert.match(nginx, /include \/etc\/nginx\/generated\/observability-locations\.conf;/)
  assert.doesNotMatch(nginx, /grafana:3000|alloy:12347/)
  assert.doesNotMatch(nginx, /location \/alloy/)
})

test('environment overlays isolate full-only secrets and frontend build arguments', () => {
  assert.match(production(), /MINIO_ROOT_USER: \$\{MINIO_ROOT_USER:\?/)
  assert.match(staging(), /MINIO_ROOT_PASSWORD: \$\{MINIO_ROOT_PASSWORD:\?/)
  for (const secret of ['GRAFANA_ADMIN_USER', 'GRAFANA_ADMIN_PASSWORD', 'INTERNAL_METRICS_TOKEN', 'GRAFANA_WEBHOOK_TOKEN', 'LOG_EXPORT_DOWNLOAD_SECRET', 'FARO_ALLOWED_ORIGINS']) {
    assert.doesNotMatch(production(), new RegExp(`\\$\\{${secret}:\\?`))
    assert.doesNotMatch(staging(), new RegExp(`\\$\\{${secret}:\\?`))
    assert.match(observabilityProduction(), new RegExp(`\\$\\{${secret}:\\?`))
    assert.match(observabilityStaging(), new RegExp(`\\$\\{${secret}:\\?`))
  }
  assert.match(observabilityProduction(), /GF_SERVER_ROOT_URL: \$\{PUBLIC_BASE_URL:\?[^}]+\}\/grafana\//)
  assert.match(observabilityStaging(), /GF_SERVER_ROOT_URL: \$\{PUBLIC_BASE_URL:\?[^}]+\}\/grafana\//)
  const dockerfile = read('frontend/Dockerfile')
  assert.match(dockerfile, /ARG VITE_OBSERVABILITY_MODE=basic/)
  assert.match(dockerfile, /ARG VITE_GRAFANA_BASE_URL=/)
  assert.match(dockerfile, /50-observability-locations\.sh/)
})

test('CI performs runtime Compose and Nginx validation and basic deploys remove optional containers', () => {
  const ci = read('.github/workflows/ci.yml')
  assert.match(ci, /sh scripts\/verify-observability-config\.sh --require-runtime/)

  const productionWorkflow = read('.github/workflows/deploy-production.yml')
  assert.match(productionWorkflow, /scripts\/deploy-production\.sh/)
  assert.match(
    read('scripts/deploy-production.sh'),
    /compose_for_tag .* up -d --no-build --remove-orphans/,
    'the delegated production entrypoint must remove old optional services',
  )

  const stagingWorkflow = read('.github/workflows/deploy-staging.yml')
  assert.match(
    stagingWorkflow,
    /docker compose .* up -d --remove-orphans/,
    '.github/workflows/deploy-staging.yml must remove old optional services',
  )
})
