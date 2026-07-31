import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from './permissions.guard';

function createContext(userId: number) {
  return {
    getHandler: jest.fn(), getClass: jest.fn(),
    switchToHttp: () => ({ getRequest: () => ({ user: { userId } }) }),
  } as any;
}

function createPrisma(options: {
  tenantPermissions: string[];
  roleCode?: string;
  rolePermissions?: string[];
}) {
  return {
    requireTenantId: jest.fn().mockReturnValue(1),
    withTenantWhere: jest.fn((where = {}) => ({ ...where, tenantId: 1 })),
    tenantMenuGrant: {
      findMany: jest.fn().mockResolvedValue(
        options.tenantPermissions.map((permission, id) => ({
          systemMenu: { id: id + 1, permission, path: null },
        })),
      ),
    },
    user: {
      findFirst: jest.fn().mockResolvedValue({
        roles: [{ id: 7, code: options.roleCode ?? 'operator' }],
      }),
    },
    roleMenuGrant: {
      findMany: jest.fn().mockResolvedValue(
        (options.rolePermissions ?? []).map((permission) => ({
          systemMenu: { permission, path: null },
        })),
      ),
    },
  } as any;
}

describe('PermissionsGuard', () => {
  const reflectorFor = (permission: string) => ({
    getAllAndOverride: jest.fn().mockReturnValue([permission]),
  }) as unknown as Reflector;

  it('allows a role grant inside the tenant feature ceiling', async () => {
    const guard = new PermissionsGuard(
      reflectorFor('system:user:view'),
      createPrisma({
        tenantPermissions: ['system:user:view'],
        rolePermissions: ['system:user:view'],
      }),
    );
    await expect(guard.canActivate(createContext(1))).resolves.toBe(true);
  });

  it('allows admin inside the tenant feature ceiling without a role grant', async () => {
    const guard = new PermissionsGuard(
      reflectorFor('system:user:delete'),
      createPrisma({ tenantPermissions: ['system:user:delete'], roleCode: 'admin' }),
    );
    await expect(guard.canActivate(createContext(1))).resolves.toBe(true);
  });

  it('rejects admin when a permission is outside the tenant feature ceiling', async () => {
    const guard = new PermissionsGuard(
      reflectorFor('system:menu:delete'),
      createPrisma({ tenantPermissions: ['system:menu:view'], roleCode: 'admin' }),
    );
    await expect(guard.canActivate(createContext(1))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects users without the required role grant', async () => {
    const guard = new PermissionsGuard(
      reflectorFor('system:user:delete'),
      createPrisma({ tenantPermissions: ['system:user:delete'], rolePermissions: [] }),
    );
    await expect(guard.canActivate(createContext(1))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it.each([
    'system:audit:view',
    'system:login-log:view',
    'system:access-log:view',
    'system:error-log:view',
    'system:job-log:view',
    'system:alert:view',
    'system:log-archive:view',
  ])('temporarily accepts system:log:view as the read-only alias for %s', async (permission) => {
    const guard = new PermissionsGuard(
      reflectorFor(permission),
      createPrisma({
        tenantPermissions: ['system:log:view'],
        rolePermissions: ['system:log:view'],
      }),
    );
    await expect(guard.canActivate(createContext(1))).resolves.toBe(true);
  });

  it.each([
    'system:error-log:process',
    'system:alert:ack',
    'system:audit:export',
    'system:login-log:export',
    'system:log-archive:manage',
  ])('does not expand the legacy permission into mutating permission %s', async (permission) => {
    const guard = new PermissionsGuard(
      reflectorFor(permission),
      createPrisma({
        tenantPermissions: ['system:log:view'],
        rolePermissions: ['system:log:view'],
      }),
    );
    await expect(guard.canActivate(createContext(1))).rejects.toBeInstanceOf(ForbiddenException);
  });
});
