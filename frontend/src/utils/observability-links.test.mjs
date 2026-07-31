import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildGrafanaLogsUrl,
  buildGrafanaTraceUrl,
  resolveGrafanaBaseUrl,
  resolveSafeLogDownloadUrl,
} from './observability-links.ts'

const ORIGIN = 'https://admin.example.com'

test('accepts only same-origin or explicitly allowlisted HTTP(S) Grafana bases', () => {
  assert.equal(resolveGrafanaBaseUrl('/grafana/', ORIGIN, []), 'https://admin.example.com/grafana/')
  assert.equal(
    resolveGrafanaBaseUrl('https://grafana.example.com/ops/', ORIGIN, ['https://grafana.example.com']),
    'https://grafana.example.com/ops/',
  )

  for (const unsafe of [
    'javascript:alert(1)',
    'data:text/html,unsafe',
    'https://user:password@admin.example.com/grafana',
    'https://other.example.com/grafana',
  ]) {
    assert.equal(resolveGrafanaBaseUrl(unsafe, ORIGIN, []), null)
  }
})

test('encodes request and trace identifiers inside Grafana Explore URLs', () => {
  const requestId = 'request/with spaces?&="中文"'
  const traceId = '0123456789abcdef0123456789abcdef'
  const logs = buildGrafanaLogsUrl({
    baseUrl: '/grafana/', currentOrigin: ORIGIN, allowedOrigins: [], requestId,
    startTime: '2026-07-30T12:00:00.000Z', endTime: '2026-07-31T12:00:00.000Z',
  })
  const trace = buildGrafanaTraceUrl({
    baseUrl: '/grafana/', currentOrigin: ORIGIN, allowedOrigins: [], traceId,
  })

  assert.ok(logs)
  assert.ok(trace)
  assert.equal(logs.includes(requestId), false)
  const panes = JSON.parse(new URL(logs).searchParams.get('panes'))
  assert.equal(panes.logs.datasource, 'loki')
  assert.equal(panes.logs.queries[0].expr, `{service_name=~".+"} | json | requestId = ${JSON.stringify(requestId)}`)
  assert.equal(panes.logs.queries[0].expr.startsWith('{requestId='), false)
  const tracePanes = JSON.parse(new URL(trace).searchParams.get('panes'))
  assert.equal(tracePanes.traces.datasource, 'tempo')
  assert.equal(tracePanes.traces.queries[0].query, `{ trace:id = "${traceId}" }`)
})

test('rejects untrusted backend download URLs and accepts only exact same-origin proxy paths', () => {
  const archiveId = '123e4567-e89b-42d3-a456-426614174000'
  const jobId = '6ba7b810-9dad-41d1-80b4-00c04fd430c8'
  assert.equal(
    resolveSafeLogDownloadUrl(`/api/log-archives/download/${archiveId}?token=signed`, ORIGIN),
    `/api/log-archives/download/${archiveId}?token=signed`,
  )
  assert.equal(
    resolveSafeLogDownloadUrl(`https://admin.example.com/api/log-exports/download/${jobId}?token=signed`, ORIGIN),
    `/api/log-exports/download/${jobId}?token=signed`,
  )

  for (const unsafe of [
    'javascript:alert(1)',
    `https://storage.internal/api/log-archives/download/${archiveId}?token=signed`,
    `https://user:password@admin.example.com/api/log-archives/download/${archiveId}?token=signed`,
    `/api/log-archives/not-download/${archiveId}?token=signed`,
    `/api/log-exports/download/${jobId}`,
  ]) {
    assert.equal(resolveSafeLogDownloadUrl(unsafe, ORIGIN), null)
  }
})
