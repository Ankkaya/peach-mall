import { Readable } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { LogArchiveService } from './log-archive.service';

const ROWS = [
  { eventId: 'e-1', actorDomain: 'TENANT', tenantId: 7, action: 'CREATE', password: 'secret' },
  { eventId: 'e-2', actorDomain: 'TENANT', tenantId: 7, action: 'UPDATE' },
  { eventId: 'e-3', actorDomain: 'TENANT', tenantId: 7, action: 'DELETE' },
];

describe('LogArchiveService', () => {
  function setup(overrides: { reread?: (buffer: Buffer) => Buffer; uploadError?: Error } = {}) {
    let stored = Buffer.alloc(0);
    const manifests = new Map<number, any>();
    const stages: any[] = [];
    let id = 0;
    const manifestDelegate = {
      create: jest.fn(async ({ data }) => {
        const row = { id: ++id, ...data };
        manifests.set(row.id, row);
        return row;
      }),
      update: jest.fn(async ({ where, data }) => {
        const row = { ...manifests.get(where.id), ...data };
        manifests.set(row.id, row);
        return row;
      }),
      findFirst: jest.fn(async ({ where }) => {
        const row = [...manifests.values()].find((item) =>
          (where.id === undefined || item.id === where.id) &&
          (where.archiveId === undefined || item.archiveId === where.archiveId));
        return row ?? null;
      }),
    };
    const tenantPrisma: any = {
      requireTenantId: jest.fn().mockReturnValue(7),
      withTenantData: jest.fn((data) => ({ ...data, tenantId: 7 })),
      withTenantWhere: jest.fn((where) => ({ ...where, tenantId: 7 })),
      logArchiveManifest: manifestDelegate,
      logArchiveRestoreStage: {
        createMany: jest.fn(async ({ data }) => {
          let count = 0;
          for (const row of data) {
            if (!stages.some((item) => item.archiveId === row.archiveId && item.eventId === row.eventId)) {
              stages.push({ id: stages.length + 1, ...row });
              count += 1;
            }
          }
          return { count };
        }),
        findMany: jest.fn(async ({ where }) => stages.filter((row) =>
          row.archiveId === where.archiveId && row.status === where.status)),
        updateMany: jest.fn(async ({ where, data }) => {
          const selected = stages.filter((row) => row.archiveId === where.archiveId && row.status === where.status);
          selected.forEach((row) => Object.assign(row, data));
          return { count: selected.length };
        }),
      },
      operationLog: { upsert: jest.fn() },
      loginLog: { upsert: jest.fn() },
    };
    tenantPrisma.runLogRestoreTransaction = jest.fn(async (callback) => callback({
      operationLog: tenantPrisma.operationLog,
      loginLog: tenantPrisma.loginLog,
      logArchiveRestoreStage: tenantPrisma.logArchiveRestoreStage,
    }));
    const platformPrisma: any = { logArchiveManifest: manifestDelegate };
    const minio = {
      uploadObservabilityStream: jest.fn(async (_key, stream: Readable) => {
        if (overrides.uploadError) throw overrides.uploadError;
        const chunks: Buffer[] = [];
        for await (const chunk of stream) chunks.push(Buffer.from(chunk));
        stored = Buffer.concat(chunks);
      }),
      downloadObservabilityStream: jest.fn(async () =>
        Readable.from(overrides.reread ? overrides.reread(stored) : stored)),
    };
    const sanitizer = { sanitize: jest.fn((row) => ({ ...row, password: row.password ? '[REDACTED]' : undefined })) };
    const service = new LogArchiveService(tenantPrisma as any, platformPrisma as any, minio as any, sanitizer as any);
    return {
      service, minio, manifestDelegate, tenantPrisma, stages,
      getStored: () => stored,
      replaceStored: (value: Buffer) => { stored = Buffer.from(value); },
    };
  }

  it('creates and re-verifies a deterministic three-row NDJSON.GZ archive', async () => {
    const { service, getStored } = setup();
    const manifest = await service.createVerifiedArchive({
      actorDomain: 'TENANT', tenantId: 7, logType: 'operation',
      rangeStart: new Date('2026-01-01T00:00:00Z'), rangeEnd: new Date('2026-02-01T00:00:00Z'), rows: ROWS,
    });
    const compressed = getStored();
    const lines = gunzipSync(compressed).toString('utf8').trimEnd().split('\n');

    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('[REDACTED]');
    expect(manifest.recordCount).toBe(3);
    expect(manifest.sha256).toBe(createHash('sha256').update(compressed).digest('hex'));
    expect(manifest.status).toBe('VERIFIED');
    expect(manifest.objectKey).toMatch(/^log-archives\/test\/TENANT\/7\/operation\/2026\/01\/[0-9a-f-]+\.ndjson\.gz$/);
  });

  it('fails verification after any compressed byte is changed', async () => {
    const { service, manifestDelegate } = setup({ reread: (buffer) => {
      const changed = Buffer.from(buffer);
      changed[Math.floor(changed.length / 2)] ^= 1;
      return changed;
    } });
    await expect(service.createVerifiedArchive({
      actorDomain: 'TENANT', tenantId: 7, logType: 'operation',
      rangeStart: new Date('2026-01-01'), rangeEnd: new Date('2026-02-01'), rows: ROWS,
    })).rejects.toThrow('归档复验失败');
    expect(manifestDelegate.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'FAILED' }),
    }));
  });

  it('never deletes source rows when upload or re-verification fails', async () => {
    const deleteSource = jest.fn();
    const { service } = setup({ uploadError: new Error('MinIO down') });
    await expect(service.archiveAndDelete({
      actorDomain: 'TENANT', tenantId: 7, logType: 'operation',
      rangeStart: new Date('2026-01-01'), rangeEnd: new Date('2026-02-01'), rows: ROWS,
    }, deleteSource)).rejects.toThrow('MinIO down');
    expect(deleteSource).not.toHaveBeenCalled();
  });

  it('never deletes source rows when the uploaded bytes fail re-verification', async () => {
    const deleteSource = jest.fn();
    const { service } = setup({ reread: (buffer) => {
      const changed = Buffer.from(buffer);
      changed[0] ^= 1;
      return changed;
    } });
    await expect(service.archiveAndDelete({
      actorDomain: 'TENANT', tenantId: 7, logType: 'operation',
      rangeStart: new Date('2026-01-01'), rangeEnd: new Date('2026-02-01'), rows: ROWS,
    }, deleteSource)).rejects.toThrow('归档复验失败');
    expect(deleteSource).not.toHaveBeenCalled();
  });

  it('deletes in bounded batches only after the manifest is VERIFIED', async () => {
    const deleted: string[][] = [];
    const { service } = setup();
    await service.archiveAndDelete({
      actorDomain: 'TENANT', tenantId: 7, logType: 'operation',
      rangeStart: new Date('2026-01-01'), rangeEnd: new Date('2026-02-01'), rows: ROWS,
    }, async (ids) => { deleted.push(ids); return ids.length; }, 2);
    expect(deleted).toEqual([['e-1', 'e-2'], ['e-3']]);
  });

  it('a failed restore verification writes neither staging nor production tables', async () => {
    const { service, getStored, replaceStored, tenantPrisma, stages } = setup();
    const manifest = await service.createVerifiedArchive({
      actorDomain: 'TENANT', tenantId: 7, logType: 'operation',
      rangeStart: new Date('2026-01-01'), rangeEnd: new Date('2026-02-01'), rows: ROWS,
    });
    const changed = Buffer.from(getStored());
    changed[changed.length - 1] ^= 1;
    replaceStored(changed);

    await expect(service.stageRestore({
      archiveId: manifest.archiveId, actorDomain: 'TENANT', tenantId: 7, adminUserId: 9,
    })).rejects.toThrow('归档复验失败');
    expect(stages).toHaveLength(0);
    expect(tenantPrisma.operationLog.upsert).not.toHaveBeenCalled();
  });

  it('restores only through staging and requires a reason before idempotent eventId merge', async () => {
    const { service, tenantPrisma, stages } = setup();
    const manifest = await service.createVerifiedArchive({
      actorDomain: 'TENANT', tenantId: 7, logType: 'operation',
      rangeStart: new Date('2026-01-01'), rangeEnd: new Date('2026-02-01'), rows: ROWS,
    });
    await service.stageRestore({
      archiveId: manifest.archiveId, actorDomain: 'TENANT', tenantId: 7, adminUserId: 9,
    });
    expect(tenantPrisma.operationLog.upsert).not.toHaveBeenCalled();
    await expect(service.mergeRestore({
      archiveId: manifest.archiveId, actorDomain: 'TENANT', tenantId: 7,
      adminUserId: 9, reason: 'short',
    })).rejects.toThrow('恢复原因');

    await expect(service.mergeRestore({
      archiveId: manifest.archiveId, actorDomain: 'TENANT', tenantId: 7,
      adminUserId: 9, reason: '管理员确认归档校验无误并批准恢复',
    })).resolves.toEqual({ archiveId: manifest.archiveId, mergedCount: 3 });
    expect(tenantPrisma.operationLog.upsert).toHaveBeenCalledTimes(3);
    expect(tenantPrisma.operationLog.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { eventId: 'e-1' }, update: {},
    }));
    expect(stages.every((row) => row.status === 'MERGED')).toBe(true);

    await expect(service.mergeRestore({
      archiveId: manifest.archiveId, actorDomain: 'TENANT', tenantId: 7,
      adminUserId: 9, reason: '管理员再次确认这是幂等重复恢复请求',
    })).resolves.toEqual({ archiveId: manifest.archiveId, mergedCount: 0 });
  });

  it('returns the actual createMany count when repeated staging skips duplicate rows', async () => {
    const { service } = setup();
    const manifest = await service.createVerifiedArchive({
      actorDomain: 'TENANT', tenantId: 7, logType: 'operation',
      rangeStart: new Date('2026-01-01'), rangeEnd: new Date('2026-02-01'), rows: ROWS,
    });
    await expect(service.stageRestore({
      archiveId: manifest.archiveId, actorDomain: 'TENANT', tenantId: 7, adminUserId: 9,
    })).resolves.toEqual({ archiveId: manifest.archiveId, stagedCount: 3 });
    await expect(service.stageRestore({
      archiveId: manifest.archiveId, actorDomain: 'TENANT', tenantId: 7, adminUserId: 9,
    })).resolves.toEqual({ archiveId: manifest.archiveId, stagedCount: 0 });
  });

  it('rolls back all restored production rows and stage states when a middle upsert fails', async () => {
    const { service, tenantPrisma, stages } = setup();
    const production = new Map<string, unknown>();
    tenantPrisma.operationLog.upsert.mockImplementation(async ({ where, create }) => {
      if (where.eventId === 'e-2') throw new Error('middle insert failed');
      production.set(where.eventId, create);
    });
    tenantPrisma.runLogRestoreTransaction.mockImplementation(async (callback) => {
      const productionSnapshot = new Map(production);
      const stageSnapshot = stages.map((row) => ({ ...row }));
      try {
        return await callback({
          operationLog: tenantPrisma.operationLog,
          loginLog: tenantPrisma.loginLog,
          logArchiveRestoreStage: tenantPrisma.logArchiveRestoreStage,
        });
      } catch (error) {
        production.clear();
        for (const [key, value] of productionSnapshot) production.set(key, value);
        stages.splice(0, stages.length, ...stageSnapshot);
        throw error;
      }
    });
    const manifest = await service.createVerifiedArchive({
      actorDomain: 'TENANT', tenantId: 7, logType: 'operation',
      rangeStart: new Date('2026-01-01'), rangeEnd: new Date('2026-02-01'), rows: ROWS,
    });
    await service.stageRestore({
      archiveId: manifest.archiveId, actorDomain: 'TENANT', tenantId: 7, adminUserId: 9,
    });
    await expect(service.mergeRestore({
      archiveId: manifest.archiveId, actorDomain: 'TENANT', tenantId: 7,
      adminUserId: 9, reason: '管理员确认执行事务性日志恢复',
    })).rejects.toThrow('middle insert failed');
    expect(production.size).toBe(0);
    expect(stages.every((row) => row.status === 'STAGED')).toBe(true);
  });
});
