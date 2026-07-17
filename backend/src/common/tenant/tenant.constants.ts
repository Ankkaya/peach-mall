export const TENANT_ID_HEADER = 'tenant_id';
export const TENANT_ID_FALLBACK_HEADER = 'x-tenant-id';

export const TENANCY_MODES = ['multi', 'single'] as const;
export type TenancyMode = (typeof TENANCY_MODES)[number];
