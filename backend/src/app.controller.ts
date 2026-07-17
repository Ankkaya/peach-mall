import { Controller, Get } from '@nestjs/common';
import { TenancyConfigService } from './common/tenant/tenancy-config.service';

@Controller()
export class AppController {
  constructor(private readonly tenancyConfig: TenancyConfigService) {}

  @Get('health')
  health() {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('deployment')
  deployment() {
    return {
      tenancyMode: this.tenancyConfig.mode,
      tenantSelectionEnabled: this.tenancyConfig.isMulti(),
    };
  }
}
