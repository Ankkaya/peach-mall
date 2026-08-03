import { Module } from '@nestjs/common';
import {
  getObservabilityMode,
  type ObservabilityMode,
} from '@/common/observability/observability-mode';
import { SystemLogsCoreModule } from './system-logs-core.module';
import { SystemLogsFullModule } from './system-logs-full.module';

export function systemLogsImports(mode: ObservabilityMode) {
  return mode === 'full' ? [SystemLogsFullModule] : [SystemLogsCoreModule];
}

const selectedModules = systemLogsImports(getObservabilityMode());

@Module({
  imports: selectedModules,
  exports: selectedModules,
})
export class SystemLogsModule {}
