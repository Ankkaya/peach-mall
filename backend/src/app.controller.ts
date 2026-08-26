import {
  Controller,
  Get,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { TenancyConfigService } from './common/tenant/tenancy-config.service';
import { PlatformPrismaService } from './infrastructure/prisma/platform-prisma.service';
import { RedisService } from './infrastructure/redis/redis.service';
import { MinioService } from './infrastructure/minio/minio.service';

@Controller()
export class AppController {
  private readonly logger = new Logger(AppController.name);

  constructor(
    private readonly tenancyConfig: TenancyConfigService,
    private readonly prisma: PlatformPrismaService,
    private readonly redis: RedisService,
    private readonly minio: MinioService,
  ) {}

  @Get('health')
  health() {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('health/ready')
  async readiness() {
    const checks = await Promise.allSettled([
      this.prisma.checkHealth(),
      this.redis.checkHealth(),
      this.minio.checkHealth(),
    ]);
    const names = ['database', 'redis', 'minio'] as const;
    const failed = checks
      .map((result, index) => ({ result, name: names[index] }))
      .filter(({ result }) => result.status === 'rejected');

    if (failed.length > 0) {
      this.logger.warn(`依赖服务未就绪: ${failed.map(({ name }) => name).join(', ')}`);
      throw new ServiceUnavailableException('依赖服务未就绪');
    }

    return {
      status: 'ready',
      checks: {
        database: 'ok',
        redis: 'ok',
        minio: 'ok',
      },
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
