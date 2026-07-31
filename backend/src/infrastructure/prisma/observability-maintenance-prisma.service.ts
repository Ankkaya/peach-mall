import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * Narrow cross-tenant database surface for the system-owned retention job.
 * It is never injected into HTTP controllers or tenant request services.
 */
@Injectable()
export class ObservabilityMaintenancePrismaService {
  constructor(private readonly prisma: PrismaService) {}

  get tenant() { return this.prisma.tenant; }
  get operationLog() { return this.prisma.operationLog; }
  get loginLog() { return this.prisma.loginLog; }
  get platformOperationLog() { return this.prisma.platformOperationLog; }
  get platformLoginLog() { return this.prisma.platformLoginLog; }
  get apiAccessLog() { return this.prisma.apiAccessLog; }
  get apiErrorLog() { return this.prisma.apiErrorLog; }
  get frontendErrorLog() { return this.prisma.frontendErrorLog; }
  get jobExecutionLog() { return this.prisma.jobExecutionLog; }
  get logRetentionRun() { return this.prisma.logRetentionRun; }
  get logArchiveManifest() { return this.prisma.logArchiveManifest; }

  executePartitionTransaction(statements: readonly string[]): Promise<void> {
    return this.prisma.$transaction(async (transaction) => {
      for (const statement of statements) await transaction.$executeRawUnsafe(statement);
    }, { timeout: 60_000, maxWait: 10_000 });
  }

  queryPartitionNames(): Promise<Array<{ name: string }>> {
    return this.prisma.$queryRawUnsafe(`
      SELECT child.relname AS name
      FROM pg_inherits
      JOIN pg_class parent ON pg_inherits.inhparent = parent.oid
      JOIN pg_class child ON pg_inherits.inhrelid = child.oid
      WHERE parent.relname = 'ApiAccessLog'
    `);
  }

  executeRaw(statement: string): Promise<number> {
    return this.prisma.$executeRawUnsafe(statement);
  }
}
