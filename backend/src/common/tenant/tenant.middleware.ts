import { Injectable, NestMiddleware } from '@nestjs/common';
import { TenantContextService } from './tenant-context.service';
import { TenancyConfigService } from './tenancy-config.service';

@Injectable()
export class TenantMiddleware implements NestMiddleware {
  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly tenancyConfig: TenancyConfigService,
  ) {}

  use(req: any, _res: any, next: () => void): void {
    // single 模式完全忽略客户端租户头，防止通过请求切换租户。
    const headerTenantId = this.tenancyConfig.isMulti()
      ? this.tenantContext.parseHeader(req.headers)
      : undefined;
    const tenantId = this.tenancyConfig.resolveTenantId(headerTenantId);
    req.tenantId = tenantId;
    this.tenantContext.run({ tenantId }, next);
  }
}
