import { Module } from '@nestjs/common';
import { SystemLogsFullModule } from '@/domains/system-logs/system-logs-full.module';
import { FullPlatformLogsController } from './full-platform-logs.controller';
import { PlatformLogsCoreModule } from './platform-logs-core.module';

@Module({
  imports: [PlatformLogsCoreModule, SystemLogsFullModule],
  controllers: [FullPlatformLogsController],
  exports: [PlatformLogsCoreModule],
})
export class PlatformLogsFullModule {}
