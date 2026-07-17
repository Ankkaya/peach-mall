import { Injectable } from '@nestjs/common';
import { TENANCY_MODES, type TenancyMode } from './tenant.constants';

@Injectable()
export class TenancyConfigService {
  readonly mode: TenancyMode;
  readonly defaultTenantId?: number;

  constructor() {
    const value = (process.env.TENANCY_MODE || 'multi').trim().toLowerCase();
    if (!TENANCY_MODES.includes(value as TenancyMode)) {
      throw new Error(`TENANCY_MODE 只能是 ${TENANCY_MODES.join(' 或 ')}`);
    }

    this.mode = value as TenancyMode;
    if (this.mode === 'single') {
      this.defaultTenantId = this.parseDefaultTenantId(process.env.DEFAULT_TENANT_ID);
    }
  }

  isMulti(): boolean {
    return this.mode === 'multi';
  }

  isSingle(): boolean {
    return this.mode === 'single';
  }

  resolveTenantId(headerTenantId?: number): number | undefined {
    return this.isSingle() ? this.defaultTenantId : headerTenantId;
  }

  private parseDefaultTenantId(value: string | undefined): number {
    const tenantId = Number(value?.trim());
    if (!Number.isInteger(tenantId) || tenantId <= 0) {
      throw new Error('TENANCY_MODE=single 时 DEFAULT_TENANT_ID 必须是正整数');
    }
    return tenantId;
  }
}
