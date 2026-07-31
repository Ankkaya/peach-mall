import { SensitiveDataSanitizer } from './sensitive-data-sanitizer';
import { serializeManagedLog } from './managed-log-serializer';

describe('serializeManagedLog', () => {
  const sanitizer = new SensitiveDataSanitizer();

  it('returns only safe fields and allowlisted correlation parameters', () => {
    const result = serializeManagedLog({
      id: 1,
      message: 'Bearer very-secret-access-token',
      requestId: 'javascript:alert(1)',
      traceId: 'a'.repeat(32),
      grafanaBaseUrl: 'javascript:alert(1)',
      objectKey: 'private/archive.ndjson.gz',
      internalCredential: 'must-not-leak',
    }, sanitizer);

    expect(result).toEqual({
      id: 1,
      message: 'Bearer [REDACTED]',
      traceId: 'a'.repeat(32),
      grafana: { traceId: 'a'.repeat(32) },
    });
    expect(result).not.toHaveProperty('grafanaBaseUrl');
    expect(result).not.toHaveProperty('objectKey');
    expect(result).not.toHaveProperty('internalCredential');
  });
});
