import { Injectable, NestMiddleware } from '@nestjs/common';
import { TenantContextService } from './tenant-context.service';
import { TenancyConfigService } from './tenancy-config.service';
import { ModuleRef } from '@nestjs/core';
import { TenantLookupService } from '@/infrastructure/prisma/tenant-lookup.service';

@Injectable()
export class TenantMiddleware implements NestMiddleware {
  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly tenancyConfig: TenancyConfigService,
    private readonly moduleRef: ModuleRef,
  ) {}

  async use(req: any, _res: any, next: () => void): Promise<void> {
    // Provider callbacks have no user-controlled tenant header; their
    // controller resolves the tenant from the unguessable callback token.
    if (String(req.path || req.url || '').startsWith('/payment-callbacks/') || String(req.path || req.url || '').startsWith('/mall-callbacks/')) {
      next();
      return;
    }
    // single 模式完全忽略客户端租户头，防止通过请求切换租户。
    let headerTenantId = this.tenancyConfig.isMulti()
      ? this.tenantContext.parseHeader(req.headers)
      : undefined;
    // Public clients (H5/mini-program) use a tenant code rather than the
    // internal numeric ID. Resolve it through the restricted lookup service
    // so a client can select a public tenant without learning or submitting
    // an implementation detail of the database.
    if (headerTenantId === undefined && this.tenancyConfig.isMulti()) {
      const tenantCode = req.headers?.['x-tenant-code'];
      if (typeof tenantCode === 'string' && tenantCode.trim()) {
        const lookup = this.moduleRef.get(TenantLookupService, { strict: false });
        headerTenantId = await lookup.resolveActiveTenantId(tenantCode);
      }
    }
    if (headerTenantId === undefined && this.tenancyConfig.isMulti()) {
      const appId = req.headers?.['x-wechat-appid'];
      if (typeof appId === 'string' && appId.trim()) {
        const lookup = this.moduleRef.get(TenantLookupService, { strict: false });
        headerTenantId = await lookup.resolveWechatAppTenantId(appId);
      }
    }
    const tenantId = this.tenancyConfig.resolveTenantId(headerTenantId);
    req.tenantId = tenantId;
    this.tenantContext.run({ tenantId }, next);
  }
}
