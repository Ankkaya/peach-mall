import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isAllowedFaroUrl,
  redactUrl,
  sanitizeErrorText,
  sanitizeFaroItem,
  utf8ByteLength,
} from './privacy.ts'

test('redacts sensitive URL query values without removing safe query values', () => {
  assert.equal(
    redactUrl('https://app.test/users?token=secret&q=ok'),
    'https://app.test/users?token=%5BREDACTED%5D&q=ok',
  )
  assert.equal(
    redactUrl('/callback?code=oauth-code&signature=signed&q=visible'),
    '/callback?code=%5BREDACTED%5D&signature=%5BREDACTED%5D&q=visible',
  )
  assert.equal(
    redactUrl('/callback?accessToken=a&refresh_token=b&apiKey=c&jwt=d#access_token=e&state=ok'),
    '/callback?accessToken=%5BREDACTED%5D&refresh_token=%5BREDACTED%5D&apiKey=%5BREDACTED%5D&jwt=%5BREDACTED%5D#access_token=%5BREDACTED%5D&state=ok',
  )
  assert.equal(
    redactUrl('/#/callback?code=oauth-code&tab=safe'),
    '/#/callback?code=%5BREDACTED%5D&tab=safe',
  )
})

test('allows Faro transport only on the current origin or an explicit origin allowlist', () => {
  const currentOrigin = 'https://admin.example.com'
  assert.equal(isAllowedFaroUrl('/collect/faro', currentOrigin, []), true)
  assert.equal(isAllowedFaroUrl('https://admin.example.com/collect/faro', currentOrigin, []), true)
  assert.equal(isAllowedFaroUrl('https://observe.example.com/faro', currentOrigin, []), false)
  assert.equal(
    isAllowedFaroUrl('https://observe.example.com/faro', currentOrigin, ['https://observe.example.com']),
    true,
  )
  assert.equal(isAllowedFaroUrl('javascript:alert(1)', currentOrigin, ['javascript:']), false)
})

test('sanitizes every Faro item before transport and drops forbidden browser data', () => {
  const sanitized = sanitizeFaroItem({
    type: 'exception',
    url: 'https://app.test/path?password=query-canary&q=kept',
    headers: {
      Authorization: 'Bearer authorization-canary',
      Cookie: 'cookie-canary',
      'X-Request-Id': 'request-123',
    },
    rawHeaders: [
      ['Authorization', 'Basic raw-header-canary'],
      ['X-Safe', 'visible'],
    ],
    request: { method: 'POST', body: { note: 'request-body-canary' } },
    response: { status: 500, body: 'response-body-canary' },
    body: 'top-level-body-canary',
    input: { name: 'password', value: 'input-value-canary' },
    target: { tagName: 'INPUT', value: 'target-input-canary', name: 'email' },
    localStorage: { token: 'local-storage-canary' },
    sessionStorage: { session: 'session-storage-canary' },
    attributes: {
      safe: 'kept',
      name: 'https://app.test/resource.js?accessToken=resource-token-canary',
      accessToken: 'nested-token-canary',
      'http.request.header.authorization': 'flattened-authorization-canary',
      'http.response.header.set_cookie': 'flattened-cookie-canary',
      'http.request.body': 'flattened-body-canary',
      currentUrl: '/page?signature=signature-canary&tab=safe',
    },
  })

  const serialized = JSON.stringify(sanitized)
  for (const secret of [
    'authorization-canary',
    'cookie-canary',
    'request-body-canary',
    'response-body-canary',
    'top-level-body-canary',
    'input-value-canary',
    'target-input-canary',
    'raw-header-canary',
    'local-storage-canary',
    'session-storage-canary',
    'nested-token-canary',
    'resource-token-canary',
    'flattened-authorization-canary',
    'flattened-cookie-canary',
    'flattened-body-canary',
    'query-canary',
    'signature-canary',
  ]) {
    assert.equal(serialized.includes(secret), false, secret)
  }
  assert.equal(sanitized.headers['X-Request-Id'], 'request-123')
  assert.equal(sanitized.attributes.safe, 'kept')
  assert.match(serialized, /%5BREDACTED%5D/)
})

test('strictly sanitizes and UTF-8 bounds error messages and stacks', () => {
  const output = sanitizeErrorText(
    `Bearer bearer-canary password=password-canary token=token-canary https://app.test/callback?code=code-canary&jwt=jwt-canary ${'错'.repeat(20_000)}`,
    16 * 1024,
  )

  assert.equal(output.includes('bearer-canary'), false)
  assert.equal(output.includes('password-canary'), false)
  assert.equal(output.includes('token-canary'), false)
  assert.equal(output.includes('code-canary'), false)
  assert.equal(output.includes('jwt-canary'), false)
  assert.ok(utf8ByteLength(output) <= 16 * 1024)
})
