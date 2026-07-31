import { SensitiveDataSanitizer } from './sensitive-data-sanitizer';

describe('SensitiveDataSanitizer', () => {
  const sanitizer = new SensitiveDataSanitizer();

  it('redacts registered sensitive fields recursively and case-insensitively', () => {
    const canaryPassword = ['canary', 'password'].join('-');
    const canaryKey = ['canary', 'key'].join('-');
    const canaryToken = ['canary', 'token'].join('-');

    expect(sanitizer.sanitize({
      password: canaryPassword,
      nested: [{ apiKey: canaryKey, safe: 'ok' }],
      headers: { authorization: `Bearer ${canaryToken}` },
    })).toEqual({
      password: '[REDACTED]',
      nested: [{ apiKey: '[REDACTED]', safe: 'ok' }],
      headers: { authorization: '[REDACTED]' },
    });

    expect(sanitizer.sanitize({
      refresh_TOKEN: 'secret',
      SetCookie: 'session=secret',
      privateKey: 'private',
      passwordHash: 'hash',
      safeKey: 'visible',
    })).toEqual({
      refresh_TOKEN: '[REDACTED]',
      SetCookie: '[REDACTED]',
      privateKey: '[REDACTED]',
      passwordHash: '[REDACTED]',
      safeKey: 'visible',
    });
  });

  it('handles circular references, BigInt, Buffer, and control characters safely', () => {
    const value: Record<string, unknown> = {
      count: 9_007_199_254_740_993n,
      contents: Buffer.from('secret file body'),
      message: 'first\nsecond\u0000\u001b',
      list: [1, 'safe'],
    };
    value.self = value;

    expect(sanitizer.sanitize(value)).toEqual({
      count: '9007199254740993',
      contents: { type: 'Buffer', length: 16 },
      message: 'firstsecond',
      list: [1, 'safe'],
      self: '[Circular]',
    });
  });

  it('does not mutate the source object', () => {
    const source = { password: 'secret', nested: { safe: 'ok' } };

    sanitizer.sanitize(source);

    expect(source).toEqual({ password: 'secret', nested: { safe: 'ok' } });
  });

  it('strips control characters from object keys', () => {
    expect(sanitizer.sanitize({ 'safe\nkey': 'value' })).toEqual({ safekey: 'value' });
  });

  it('redacts bounded secret patterns in ordinary string values', () => {
    const bearerToken = ['canary', 'token'].join('-');
    const jwt = [
      'eyJhbGciOiJIUzI1NiJ9',
      'eyJzdWIiOiIxMjM0NTY3ODkwIn0',
      'c2lnbmF0dXJlLXZhbHVl',
    ].join('.');
    const privateKey = [
      '-----BEGIN PRIVATE KEY-----',
      ['canary', 'private', 'material'].join('-'),
      '-----END PRIVATE KEY-----',
    ].join('\n');

    expect(sanitizer.sanitize(`Authorization: Bearer ${bearerToken}`))
      .toBe('Authorization: Bearer [REDACTED]');
    expect(sanitizer.sanitize(`session=${jwt}`)).toBe('session=[REDACTED JWT]');
    expect(sanitizer.sanitize(`loaded ${privateKey} successfully`))
      .toBe('loaded [REDACTED PRIVATE KEY] successfully');
    expect(sanitizer.sanitize('ordinary application message')).toBe('ordinary application message');
    expect(sanitizer.sanitize('Bearer of good news')).toBe('Bearer of good news');
    expect(sanitizer.sanitize('release 1.2.3 is ready')).toBe('release 1.2.3 is ready');
    expect(sanitizer.sanitize('-----BEGIN CERTIFICATE----- public -----END CERTIFICATE-----'))
      .toBe('-----BEGIN CERTIFICATE----- public -----END CERTIFICATE-----');

    const oversized = '测'.repeat(10_000);
    const bounded = sanitizer.sanitize(oversized) as string;
    expect(Buffer.byteLength(bounded, 'utf8')).toBeLessThanOrEqual(16 * 1024);
    expect(bounded).toContain('[TRUNCATED ');
  });
});
