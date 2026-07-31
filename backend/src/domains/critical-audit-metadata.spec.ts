import { AUDIT_METADATA_KEY, AuditMetadata } from '@/common/observability/audit/audit.types';
import { PlatformAccountsController } from './platform-accounts/platform-accounts.controller';
import { RolesController } from './roles/roles.controller';
import { SaasMenusController } from './saas/saas-menus.controller';
import { SaasTenantsController } from './saas/saas-tenants.controller';
import { UsersController } from './users/users.controller';

function metadata(controller: { prototype: Record<string, unknown> }, method: string) {
  return Reflect.getMetadata(
    AUDIT_METADATA_KEY,
    controller.prototype[method] as object,
  ) as AuditMetadata | undefined;
}

describe('critical audit controller metadata', () => {
  it.each([
    [UsersController, 'updateCurrentUser', 'UPDATE_OWN_PROFILE', 'users', 'User'],
    [UsersController, 'resetPassword', 'RESET_PASSWORD', 'users', 'User'],
    [UsersController, 'assignRoles', 'ASSIGN_ROLES', 'users', 'User'],
    [RolesController, 'assignMenus', 'UPDATE_ROLE_GRANTS', 'roles', 'Role'],
    [PlatformAccountsController, 'resetPassword', 'RESET_PLATFORM_PASSWORD', 'platform-accounts', 'PlatformUser'],
    [SaasTenantsController, 'remove', 'UPDATE_TENANT_STATUS', 'saas-tenants', 'Tenant'],
    [SaasTenantsController, 'changeOwner', 'CHANGE_TENANT_OWNER', 'saas-tenants', 'Tenant'],
    [SaasTenantsController, 'updateMenuGrants', 'UPDATE_TENANT_MENU_GRANTS', 'saas-tenants', 'Tenant'],
    [SaasTenantsController, 'resetAdminPassword', 'TENANT_BYPASS', 'tenant-admins', 'User'],
  ])('%s.%s declares stable critical %s metadata', (controller, method, action, module, targetType) => {
    expect(metadata(controller as never, method)).toEqual(expect.objectContaining({
      module,
      semanticAction: action,
      targetType,
      critical: true,
    }));
  });

  it.each([
    ['create', 'CREATE_SYSTEM_MENU'],
    ['update', 'UPDATE_SYSTEM_MENU'],
    ['remove', 'DELETE_SYSTEM_MENU'],
    ['removeMany', 'DELETE_SYSTEM_MENUS'],
  ])('uses stable ordinary audit metadata for system menu %s', (method, action) => {
    expect(metadata(SaasMenusController as never, method)).toEqual(expect.objectContaining({
      module: 'system-menus',
      semanticAction: action,
      targetType: 'SystemMenu',
    }));
  });
});
