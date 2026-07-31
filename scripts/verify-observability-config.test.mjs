import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const compose = () => read('docker-compose.yaml')
const production = () => read('docker-compose.production.yaml')
const staging = () => read('docker-compose.staging.yaml')

test('pins the reviewed OSS observability images and keeps their ports internal', () => {
  const yaml = compose()
  const images = [
    'grafana/grafana:12.0.2',
    'grafana/loki:3.5.1',
    'grafana/tempo:2.8.1',
    'grafana/alloy:v1.9.1',
    'prom/prometheus:v3.4.1',
    'prometheuscommunity/postgres-exporter:v0.17.1',
    'oliver006/redis_exporter:v1.74.0',
    'prom/node-exporter:v1.9.1',
    'gcr.io/cadvisor/cadvisor:v0.52.1',
  ]

  for (const image of images) assert.match(yaml, new RegExp(`image: ${image.replaceAll('.', '\\.')}`))
  assert.match(yaml, /observability-net:\s*\n\s+internal: true/)

  for (const service of ['grafana', 'loki', 'tempo', 'prometheus', 'alloy', 'postgres-exporter', 'redis-exporter', 'node-exporter', 'cadvisor']) {
    const block = yaml.match(new RegExp(`^  ${service}:\\n([\\s\\S]*?)(?=^  [a-z][a-z0-9-]*:|^volumes:|^networks:)`, 'm'))?.[1]
    assert.ok(block, `missing ${service} service`)
    assert.doesNotMatch(block, /^\s+ports:/m, `${service} must not publish host ports`)
    assert.match(block, /^\s+expose:/m, `${service} must document its internal listener`)
    assert.match(block, /^\s+healthcheck:/m, `${service} needs a healthcheck`)
    assert.match(block, /^\s+deploy:\s*\n\s+resources:\s*\n\s+limits:\s*\n\s+memory:/m, `${service} needs a memory limit`)
    assert.match(block, /^\s+logging:\s*\n\s+driver: "json-file"/m, `${service} needs bounded container logs`)
    assert.match(block, /^\s+networks:\s*\n(?:\s+- [^\n]+\n)*\s+- observability-net/m, `${service} must join the internal network`)
  }

  for (const service of ['frontend', 'backend', 'db', 'redis', 'minio']) {
    const block = yaml.match(new RegExp(`^  ${service}:\\n([\\s\\S]*?)(?=^  [a-z][a-z0-9-]*:|^volumes:|^networks:)`, 'm'))?.[1]
    assert.match(block ?? '', /^\s+networks:[\s\S]*?^\s+- observability-net/m, `${service} must join the observability network`)
  }
  assert.doesNotMatch(yaml, /image: minio\/minio:latest/)
  assert.doesNotMatch(yaml, /minioadmin/)
})

test('persists core telemetry stores and enforces the approved retention', () => {
  const yaml = compose()
  for (const volume of ['grafana-data', 'loki-data', 'tempo-data', 'prometheus-data']) {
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
  assert.match(prometheus, /backend:3001/)
})

test('provisions authenticated subpath Grafana with local data sources', () => {
  const yaml = compose()
  assert.match(yaml, /GF_AUTH_ANONYMOUS_ENABLED: "false"/)
  assert.match(yaml, /GF_SERVER_ROOT_URL: .*\/grafana\//)
  assert.match(yaml, /GF_SERVER_SERVE_FROM_SUB_PATH: "true"/)

  const datasources = read('observability/grafana/provisioning/datasources/datasources.yml')
  for (const target of ['http://prometheus:9090', 'http://loki:3100', 'http://tempo:3200']) {
    assert.match(datasources, new RegExp(target.replaceAll('/', '\\/')))
  }
  assert.match(read('observability/grafana/provisioning/dashboards/dashboards.yml'), /\/var\/lib\/grafana\/dashboards/)
  const contactPoints = read('observability/grafana/provisioning/alerting/contact-points.yml')
  assert.match(contactPoints, /name: platform-backend/)
  assert.match(contactPoints, /http:\/\/backend:3001\/internal\/observability\/grafana-alerts/)
  assert.match(contactPoints, /\$GRAFANA_WEBHOOK_TOKEN/)
  assert.match(read('observability/grafana/provisioning/alerting/policies.yml'), /receiver: platform-backend/)
})

test('generates an exact Faro Origin map and rejects injection-shaped entries', () => {
  const directory = mkdtempSync(join(tmpdir(), 'faro-origin-map-'))
  const output = join(directory, 'map.conf')
  const script = new URL('../frontend/docker-entrypoint.d/40-faro-origin-map.sh', import.meta.url)
  try {
    execFileSync('sh', [script.pathname], {
      env: {
        ...process.env,
        FARO_ALLOWED_ORIGINS: 'https://admin.example.com,http://127.0.0.1:8080',
        FARO_ORIGIN_MAP_OUTPUT: output,
      },
    })
    assert.equal(readFileSync(output, 'utf8'), [
      'map $http_origin $faro_allowed_origin {',
      '    default "";',
      '    "https://admin.example.com" "https://admin.example.com";',
      '    "http://127.0.0.1:8080" "http://127.0.0.1:8080";',
      '}',
      '',
    ].join('\n'))

    const rejected = spawnSync('sh', [script.pathname], {
      env: {
        ...process.env,
        FARO_ALLOWED_ORIGINS: 'https://admin.example.com; include /tmp/injected.conf',
        FARO_ORIGIN_MAP_OUTPUT: output,
      },
    })
    assert.notEqual(rejected.status, 0)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('restricts Grafana and Faro routes without logging query strings', () => {
  const nginx = read('frontend/nginx.conf')
  assert.match(nginx, /log_format\s+privacy_safe[^;]*\$uri[^;]*;/s)
  assert.doesNotMatch(nginx.match(/log_format\s+privacy_safe[^;]*;/s)?.[0] ?? '', /\$(?:request|request_uri)\b/)
  assert.match(nginx, /location \/grafana\//)
  assert.match(nginx, /proxy_pass http:\/\/grafana:3000/)
  assert.match(nginx, /location = \/collect\/faro/)
  assert.match(nginx, /client_max_body_size 32k/)
  assert.match(nginx, /limit_req zone=faro burst=20 nodelay/)
  assert.match(nginx, /limit_except POST OPTIONS/)
  assert.match(nginx, /if \(\$faro_allowed_origin = ""\)/)
  assert.doesNotMatch(nginx, /Access-Control-Allow-Origin \$http_origin/)
  assert.match(nginx, /proxy_pass http:\/\/alloy:12347\/collect/)
  assert.doesNotMatch(nginx, /location \/alloy/)

  const originMap = read('frontend/docker-entrypoint.d/40-faro-origin-map.sh')
  assert.match(originMap, /map \$http_origin \$faro_allowed_origin/)
  assert.match(originMap, /default "";/)
  assert.match(originMap, /grep -Eq '\^https\?\:\/\//)
  assert.doesNotMatch(originMap, /default \$http_origin/)
})

test('production and staging inject every required observability secret', () => {
  const base = compose()
  const yaml = production()
  const stagingYaml = staging()
  assert.match(yaml, /MINIO_ROOT_USER: \$\{MINIO_ROOT_USER:\?/)
  assert.match(yaml, /MINIO_ROOT_PASSWORD: \$\{MINIO_ROOT_PASSWORD:\?/)
  assert.match(yaml.match(/^  minio:\n([\s\S]*?)(?=^  [a-z])/m)?.[1] ?? '', /ports: !override \[\]/)

  for (const secret of ['GRAFANA_ADMIN_USER', 'GRAFANA_ADMIN_PASSWORD', 'INTERNAL_METRICS_TOKEN', 'GRAFANA_WEBHOOK_TOKEN', 'LOG_EXPORT_DOWNLOAD_SECRET', 'FARO_ALLOWED_ORIGINS']) {
    assert.match(yaml, new RegExp(`\\$\\{${secret}:\\?`))
    assert.match(stagingYaml, new RegExp(`\\$\\{${secret}:\\?`))
  }
  assert.match(base, /LOG_EXPORT_DOWNLOAD_SECRET: \$\{LOG_EXPORT_DOWNLOAD_SECRET:-/)
  assert.match(yaml, /GF_SERVER_ROOT_URL: \$\{PUBLIC_BASE_URL:\?[^}]+\}\/grafana\//)
  assert.match(stagingYaml, /GF_SERVER_ROOT_URL: \$\{PUBLIC_BASE_URL:\?[^}]+\}\/grafana\//)

  assert.match(yaml, /VITE_FARO_ENABLED: "true"/)
  assert.match(yaml, /VITE_FARO_URL: \/collect\/faro/)
  assert.match(yaml, /VITE_GRAFANA_BASE_URL: \/grafana\//)
  assert.match(yaml.match(/^  frontend:\n([\s\S]*?)(?=^  [a-z])/m)?.[1] ?? '', /FARO_ALLOWED_ORIGINS: \$\{FARO_ALLOWED_ORIGINS:\?/)
  const dockerfile = read('frontend/Dockerfile')
  assert.match(dockerfile, /ARG VITE_GRAFANA_BASE_URL=/)
  assert.match(dockerfile, /ARG VITE_GRAFANA_ALLOWED_ORIGINS=/)
})
