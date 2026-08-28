import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PlatformJwtAuthGuard } from '@/domains/platform-auth/guards/platform-jwt-auth.guard';
import { PlatformDashboardService } from './platform-dashboard.service';

@ApiTags('平台接口/平台总览')
@Controller('platform/dashboard')
@UseGuards(PlatformJwtAuthGuard)
@ApiBearerAuth()
export class PlatformDashboardController {
  constructor(private readonly dashboardService: PlatformDashboardService) {}

  @Get('overview')
  @ApiOperation({ summary: '平台运营总览' })
  overview() {
    return this.dashboardService.overview();
  }
}
