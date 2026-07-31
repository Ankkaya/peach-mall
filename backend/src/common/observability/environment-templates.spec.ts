import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SENSITIVE_KEYS = [
  'DATABASE_URL',
  'REDIS_PASSWORD',
  'JWT_SECRET',
  'LOG_EXPORT_DOWNLOAD_SECRET',
  'JWT_REFRESH_SECRET',
  'MINIO_ACCESS_KEY',
  'MINIO_SECRET_KEY',
  'INTERNAL_METRICS_TOKEN',
] as const;

describe.each(['staging', 'production'])('%s environment template', (environment) => {
  const templatePath = resolve(__dirname, `../../../.env.${environment}`);
  const content = readFileSync(templatePath, 'utf8');
  const values = new Map(
    content
      .split(/\r?\n/)
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => {
        const separator = line.indexOf('=');
        return [line.slice(0, separator), line.slice(separator + 1)];
      }),
  );

  it('contains no placeholder or fake secret values', () => {
    expect(content).not.toMatch(/CHANGE_ME/i);
  });

  it.each(SENSITIVE_KEYS)('leaves %s empty for deployment secret injection', (key) => {
    expect(values.has(key)).toBe(true);
    expect(values.get(key)).toBe('');
  });
});
