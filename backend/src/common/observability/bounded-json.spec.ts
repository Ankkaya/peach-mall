import { boundedJson } from './bounded-json';

describe('boundedJson', () => {
  it('returns sanitized JSON-safe text and value when the payload fits', () => {
    const circular: Record<string, unknown> = {
      password: ['canary', 'password'].join('-'),
      count: 12n,
      data: Buffer.from([1, 2, 3]),
    };
    circular.self = circular;

    const result = boundedJson(circular, 1024);

    expect(result).toEqual({
      text: JSON.stringify({
        password: '[REDACTED]',
        count: '12',
        data: { type: 'Buffer', length: 3 },
        self: '[Circular]',
      }),
      value: {
        password: '[REDACTED]',
        count: '12',
        data: { type: 'Buffer', length: 3 },
        self: '[Circular]',
      },
      truncated: false,
      originalBytes: expect.any(Number),
    });
  });

  it('enforces a UTF-8 byte limit and returns valid JSON when truncated', () => {
    const result = boundedJson({ message: '测'.repeat(100) }, 96);

    expect(result.truncated).toBe(true);
    expect(result.originalBytes).toBeGreaterThan(96);
    expect(Buffer.byteLength(result.text ?? '', 'utf8')).toBeLessThanOrEqual(96);
    expect(() => JSON.parse(result.text as string)).not.toThrow();
    expect(JSON.parse(result.text as string)).toEqual(result.value);
  });

  it('rejects invalid limits', () => {
    expect(() => boundedJson({ safe: true }, 0)).toThrow(RangeError);
    expect(() => boundedJson({ safe: true }, 1.5)).toThrow(RangeError);
  });
});
