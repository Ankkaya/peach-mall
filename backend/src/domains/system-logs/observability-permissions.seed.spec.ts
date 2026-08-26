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

  it('nests tenant log navigation under system management', () => {
    expect(source).toContain("name: '日志与安全'");
    expect(source).toMatch(/const logSecurityMenu[\s\S]+?parentId: systemMenu\.id,[\s\S]+?order: 5/);
    expect(source).toContain("{ key: 'audit-logs', name: '操作审计', path: '/system/logs/operations'");
    expect(source).toContain("{ key: 'login-logs', name: '登录安全', path: '/system/logs/logins'");
    expect(source).toContain("['audit-logs', '导出操作审计', 'system:audit:export']");
    expect(source).toContain("['login-logs', '导出登录日志', 'system:login-log:export']");
  });
});
