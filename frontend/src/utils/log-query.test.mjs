import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildLogQuery,
  createDefaultLogTimeRange,
  pickerRangeToUtc,
  validateLogTimeRange,
} from './log-query.ts'

const NOW = Date.parse('2026-07-31T12:00:00.000Z')

test('uses an explicit rolling UTC range for the previous 24 hours', () => {
  assert.deepEqual(createDefaultLogTimeRange(NOW), {
    startTime: '2026-07-30T12:00:00.000Z',
    endTime: '2026-07-31T12:00:00.000Z',
  })
})

test('converts local picker instants to UTC ISO values without changing the instant', () => {
  const start = new Date(2026, 6, 30, 8, 15).getTime()
  const end = new Date(2026, 6, 31, 9, 45).getTime()

  assert.deepEqual(pickerRangeToUtc([start, end]), {
    startTime: new Date(start).toISOString(),
    endTime: new Date(end).toISOString(),
  })
})

test('rejects reversed, invalid, and longer-than-31-day ranges', () => {
  assert.equal(validateLogTimeRange('bad', '2026-07-31T12:00:00.000Z').valid, false)
  assert.equal(validateLogTimeRange('2026-08-01T00:00:00.000Z', '2026-07-31T00:00:00.000Z').valid, false)
  assert.equal(validateLogTimeRange('2026-06-29T23:59:59.999Z', '2026-07-31T00:00:00.000Z').valid, false)
  assert.equal(validateLogTimeRange('2026-06-30T00:00:00.000Z', '2026-07-31T00:00:00.000Z').valid, true)
})

test('normalizes pagination and removes empty query values without removing false or zero', () => {
  assert.deepEqual(buildLogQuery({
    page: -3,
    pageSize: 500,
    startTime: '2026-07-30T12:00:00.000Z',
    endTime: '2026-07-31T12:00:00.000Z',
    requestId: '  request-1  ',
    traceId: '',
    slow: false,
    statusCode: 0,
    nullable: null,
  }), {
    page: 1,
    pageSize: 100,
    startTime: '2026-07-30T12:00:00.000Z',
    endTime: '2026-07-31T12:00:00.000Z',
    requestId: 'request-1',
    slow: false,
    statusCode: 0,
  })
})

