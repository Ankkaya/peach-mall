import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const TENANT_PERMISSIONS = [
  'system:observability:overview',
  'system:audit:view', 'system:audit:export',
  'system:login-log:view', 'system:login-log:export',
  'system:access-log:view',
  'system:error-log:view', 'system:error-log:process',
  'system:job-log:view',
  'system:alert:view', 'system:alert:ack',
  'system:log-archive:view', 'system:log-archive:manage',
  'system:log-export',
];

const PLATFORM_PERMISSIONS = [
  'platform:tenant:owner',
  'platform:log:audit:view',
  'platform:log:login:view',
  'platform:log:error:view',
  'platform:log:alert:view',
  'platform:log:archive:view',
  'platform:log:archive:manage',
  'platform:log:export',
];

describe('observability permission seed', () => {
  const source = readFileSync(resolve(process.cwd(), 'prisma/seed.ts'), 'utf8');

  it.each([...TENANT_PERMISSIONS, ...PLATFORM_PERMISSIONS])('contains %s', (permission) => {
    expect(source).toContain(`'${permission}'`);
  });

  it('uses unique permission codes and duplicate-safe tenant grants', () => {
    expect(source).toContain('where: { code: `permission:${permission}` }');
    expect(source).toContain('skipDuplicates: true');
    expect(new Set(TENANT_PERMISSIONS).size).toBe(TENANT_PERMISSIONS.length);
    expect(new Set(PLATFORM_PERMISSIONS).size).toBe(PLATFORM_PERMISSIONS.length);
  });
});
