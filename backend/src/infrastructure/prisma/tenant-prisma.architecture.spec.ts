import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const PROTECTED_TENANT_FILES = [
  'src/domains/auth/auth.service.ts',
  'src/domains/auth/guards/permissions.guard.ts',
  'src/domains/users/users.service.ts',
  'src/domains/roles/roles.service.ts',
  'src/domains/menus/menus.service.ts',
  'src/domains/dictionaries/dictionaries.service.ts',
  'src/domains/system-settings/system-settings.service.ts',
  'src/domains/system-logs/system-logs.service.ts',
  'src/domains/upload-records/upload-records.service.ts',
  'src/infrastructure/minio/minio.controller.ts',
] as const;

const UNRESTRICTED_PRISMA_IMPORT_ALLOWLIST = [
  'src/infrastructure/prisma/platform-prisma.service.ts',
  'src/infrastructure/prisma/observability-maintenance-prisma.service.ts',
  'src/infrastructure/prisma/prisma.module.ts',
  'src/infrastructure/prisma/tenant-prisma.service.ts',
  'src/infrastructure/prisma/tenant-lookup.service.ts',
  'src/infrastructure/prisma/tenant-relation-policy.ts',
] as const;

function listTypeScriptFiles(directory: string, prefix = 'src'): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = resolve(directory, entry.name);
    const relativePath = `${prefix}/${entry.name}`.replaceAll('\\', '/');
    if (entry.isDirectory()) {
      return listTypeScriptFiles(absolutePath, relativePath);
    }
    return entry.isFile() && entry.name.endsWith('.ts') ? [relativePath] : [];
  });
}

describe('tenant Prisma architecture boundary', () => {
  it.each(PROTECTED_TENANT_FILES)('%s does not import unrestricted PrismaService', (file) => {
    const source = readFileSync(resolve(process.cwd(), file), 'utf8');

    expect(source).not.toContain('@/infrastructure/prisma/prisma.service');
    expect(source).not.toMatch(/import\s+\{\s*PrismaService\s*\}/);
    expect(source).not.toMatch(/:\s*PrismaService\b/);
  });

  it('routes platform and SaaS administration through PlatformPrismaService', () => {
    const platformAuth = readFileSync(
      resolve(process.cwd(), 'src/domains/platform-auth/platform-auth.service.ts'),
      'utf8',
    );
    const tenantBootstrap = readFileSync(
      resolve(process.cwd(), 'src/domains/saas/tenant-bootstrap.service.ts'),
      'utf8',
    );

    expect(platformAuth).toContain('PlatformPrismaService');
    expect(tenantBootstrap).toContain('PlatformPrismaService');
    expect(platformAuth).not.toContain('/prisma.service');
    expect(tenantBootstrap).not.toContain('/prisma.service');
  });

  it('allows unrestricted PrismaService imports only inside Prisma infrastructure', () => {
    const importers = listTypeScriptFiles(resolve(process.cwd(), 'src'))
      .filter((file) => !file.endsWith('.spec.ts'))
      .filter((file) =>
        /from\s+['"][^'"]*\/prisma\.service['"]/.test(
          readFileSync(resolve(process.cwd(), file), 'utf8'),
        ),
      )
      .sort();

    expect(importers).toEqual([...UNRESTRICTED_PRISMA_IMPORT_ALLOWLIST].sort());
  });

  it('uses both explicit boundaries in mixed platform and tenant components', () => {
    const quotaService = readFileSync(
      resolve(process.cwd(), 'src/domains/saas/quota.service.ts'),
      'utf8',
    );
    const auditWorker = readFileSync(
      resolve(process.cwd(), 'src/common/observability/audit/audit.worker.ts'),
      'utf8',
    );

    expect(quotaService).toContain('TenantPrismaService');
    expect(quotaService).toContain('PlatformPrismaService');
    expect(auditWorker).toContain('TenantPrismaService');
    expect(auditWorker).toContain('PlatformPrismaService');
  });

  it('does not export the unrestricted PrismaService from PrismaModule', () => {
    const prismaModule = readFileSync(
      resolve(process.cwd(), 'src/infrastructure/prisma/prisma.module.ts'),
      'utf8',
    );

    for (const boundary of [
      'TenantPrismaService',
      'PlatformPrismaService',
      'TenantLookupService',
      'ObservabilityMaintenancePrismaService',
    ]) {
      expect(prismaModule).toMatch(new RegExp(`exports:\\s*\\[[\\s\\S]*?\\b${boundary}\\b`));
    }
    expect(prismaModule).not.toMatch(/exports:\s*\[[^\]]*\bPrismaService\b/);
  });
});
