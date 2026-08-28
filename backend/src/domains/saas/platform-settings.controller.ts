import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PlatformJwtAuthGuard } from '@/domains/platform-auth/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '@/domains/platform-auth/guards/platform-permissions.guard';
import { RequirePlatformPermissions } from '@/domains/platform-auth/decorators/platform-permissions.decorator';
import { UpdatePlatformAppearanceDto } from './dto/update-platform-appearance.dto';
import { PlatformSettingsService } from './platform-settings.service';

@ApiTags('平台接口/后台基础配置')
@Controller()
export class PlatformSettingsController {
  constructor(private readonly settingsService: PlatformSettingsService) {}

  @Get('platform-appearance')
  @ApiOperation({ summary: '获取租户后台公开外观配置' })
  getPublicAppearance() {
    return this.settingsService.getAppearance();
  }

  @Get('platform/settings/appearance')
  @UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
  @RequirePlatformPermissions('platform:setting:view')
  @ApiBearerAuth()
  @ApiOperation({ summary: '获取平台后台基础配置' })
  getAppearance() {
    return this.settingsService.getAppearance();
  }

  @Put('platform/settings/appearance')
  @UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
  @RequirePlatformPermissions('platform:setting:update')
  @ApiBearerAuth()
  @ApiOperation({ summary: '更新平台后台基础配置' })
  updateAppearance(@Body() dto: UpdatePlatformAppearanceDto) {
    return this.settingsService.updateAppearance(dto);
  }
}
