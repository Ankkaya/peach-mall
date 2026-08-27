import { TenantContextService } from './tenant-context.service';

describe('TenantContextService', () => {
  it('starts a lazy thenable before leaving the tenant context', async () => {
    const context = new TenantContextService();
    const lazy = {
      then(resolve: (value: number) => void, reject: (error: unknown) => void) {
        try {
          resolve(context.requireTenantId());
        } catch (error) {
          reject(error);
        }
      },
    };
    await expect(context.run({ tenantId: 42 }, () => lazy)).resolves.toBe(42);
  });

  it('preserves synchronous return values', () => {
    const context = new TenantContextService();
    expect(context.run({ tenantId: 7 }, () => context.requireTenantId())).toBe(7);
  });
});
