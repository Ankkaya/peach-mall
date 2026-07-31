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
});
