import { TenancyConfigService } from './tenancy-config.service';

describe('TenancyConfigService', () => {
  const originalMode = process.env.TENANCY_MODE;
  const originalDefaultTenantId = process.env.DEFAULT_TENANT_ID;

  afterEach(() => {
    restoreEnv('TENANCY_MODE', originalMode);
    restoreEnv('DEFAULT_TENANT_ID', originalDefaultTenantId);
  });

  it('defaults to fail-closed multi mode', () => {
    delete process.env.TENANCY_MODE;
    delete process.env.DEFAULT_TENANT_ID;

    const config = new TenancyConfigService();

    expect(config.mode).toBe('multi');
    expect(config.resolveTenantId(7)).toBe(7);
    expect(config.resolveTenantId()).toBeUndefined();
  });

  it('uses only the configured tenant in single mode', () => {
    process.env.TENANCY_MODE = 'single';
    process.env.DEFAULT_TENANT_ID = '12';

    const config = new TenancyConfigService();

    expect(config.resolveTenantId()).toBe(12);
    expect(config.resolveTenantId(99)).toBe(12);
  });

  it('rejects an invalid mode', () => {
    process.env.TENANCY_MODE = 'disabled';
    expect(() => new TenancyConfigService()).toThrow('TENANCY_MODE 只能是 multi 或 single');
  });

  it('requires a positive default tenant in single mode', () => {
    process.env.TENANCY_MODE = 'single';
    process.env.DEFAULT_TENANT_ID = '0';
    expect(() => new TenancyConfigService()).toThrow('DEFAULT_TENANT_ID 必须是正整数');
  });
});

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
