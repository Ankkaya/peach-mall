import { Module } from '@nestjs/common';
import {
  getObservabilityMode,
  type ObservabilityMode,
} from '@/common/observability/observability-mode';
import { PlatformLogsCoreModule } from './platform-logs-core.module';
import { PlatformLogsFullModule } from './platform-logs-full.module';

export function platformLogsImports(mode: ObservabilityMode) {
  return mode === 'full' ? [PlatformLogsFullModule] : [PlatformLogsCoreModule];
}

const selectedModules = platformLogsImports(getObservabilityMode());

@Module({
  imports: selectedModules,
  exports: selectedModules,
})
export class PlatformLogsModule {}
