import { HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of, throwError } from 'rxjs';
import { OperationLogInterceptor } from './operation-log.interceptor';
import { AUDIT_METADATA_KEY } from '../observability/audit/audit.types';
import { EXCLUDE_AUDIT_LOG_KEY } from '../observability/metrics.controller';

function createContext(request: Record<string, any>, response: Record<string, any> = {}) {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
    getHandler: jest.fn(),
    getClass: jest.fn(),
  } as any;
}

function createInterceptor(metadata?: Record<string, unknown>, excludeAudit = false) {
  const factory = { create: jest.fn((input, auditMetadata) => ({
    eventId: 'event-1',
    actorDomain: input.actorDomain,
    tenantId: input.tenantId,
    requestId: input.requestId,
    module: auditMetadata.module,
    action: auditMetadata.action,
    semanticAction: auditMetadata.semanticAction,
    targetType: auditMetadata.targetType,
    success: input.success,
    statusCode: input.statusCode,
    occurredAt: '2026-07-31T00:00:00.000Z',
  })) };
  const delivery = { enqueue: jest.fn().mockResolvedValue({ acceptedBy: 'redis' }) };
  const reflector = {
    getAllAndOverride: jest.fn((key) => {
      if (key === EXCLUDE_AUDIT_LOG_KEY) return excludeAudit;
      if (key === AUDIT_METADATA_KEY) return metadata;
      return undefined;
    }),
  } as unknown as Reflector;
  const interceptor = new OperationLogInterceptor(
    reflector,
    factory as any,
    delivery as any,
    { getTenantId: jest.fn().mockReturnValue(7) } as any,
    { error: jest.fn() } as any,
  );
  return { interceptor, factory, delivery };
}

describe('OperationLogInterceptor', () => {
  it('awaits durable acceptance while preserving the exact controller result', async () => {
    const { interceptor, delivery } = createInterceptor({
      module: 'users', action: 'UPDATE', semanticAction: 'UPDATE_USER', targetType: 'user',
    });
    const result = { ok: true };
    const request = {
      method: 'PATCH', originalUrl: '/api/users/12', params: { id: '12' },
      requestId: 'request-1', user: { userId: 9, username: 'admin' }, body: { name: 'A' },
    };

    await expect(lastValueFrom(interceptor.intercept(
      createContext(request, { statusCode: 200 }),
      { handle: () => of(result) } as any,
    ))).resolves.toBe(result);
    expect(delivery.enqueue).toHaveBeenCalledTimes(1);
  });

  it('preserves the original error and records unknown errors as HTTP 500', async () => {
    const { interceptor, factory } = createInterceptor();
    const error = new Error('boom');
    const request = {
      method: 'DELETE', originalUrl: '/api/users/12', requestId: 'request-2',
      user: { userId: 9, username: 'admin' },
    };

    await expect(lastValueFrom(interceptor.intercept(
      createContext(request, {}),
      { handle: () => throwError(() => error) } as any,
    ))).rejects.toBe(error);
    expect(factory.create).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, statusCode: 500, error }),
      expect.any(Object),
    );
  });

  it('uses HttpException status and preserves the same exception object', async () => {
    const { interceptor, factory } = createInterceptor();
    const error = new HttpException('bad', 422);
    const request = { method: 'POST', originalUrl: '/api/users', requestId: 'request-3' };

    await expect(lastValueFrom(interceptor.intercept(
      createContext(request, {}),
      { handle: () => throwError(() => error) } as any,
    ))).rejects.toBe(error);
    expect(factory.create).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 422 }),
      expect.any(Object),
    );
  });

  it.each([
    '/api/auth/login',
    '/api/platform/auth/login',
    '/api/files/upload',
    '/api/system-logs/operation',
    '/api/platform/logs/audit',
    '/api/health',
    '/internal/metrics',
  ])('excludes %s', async (path) => {
    const { interceptor, delivery } = createInterceptor();
    await lastValueFrom(interceptor.intercept(
      createContext({ method: 'POST', originalUrl: path }),
      { handle: () => of({ ok: true }) } as any,
    ));
    expect(delivery.enqueue).not.toHaveBeenCalled();
  });

  it.each([
    ['/api/system-logs/errors/backend/8/status', 'PROCESS_ERROR'],
    ['/api/system-logs/alerts/9/acknowledge', 'ACKNOWLEDGE_ALERT'],
  ])('allows explicit audit metadata to process %s', async (path, semanticAction) => {
    const { interceptor, delivery, factory } = createInterceptor({
      module: 'system-logs', action: 'UPDATE', semanticAction,
      targetType: 'ManagedLog', targetId: 'params.id', critical: false,
    });
    await lastValueFrom(interceptor.intercept(
      createContext({ method: 'PATCH', originalUrl: path, params: { id: '8' } }),
      { handle: () => of({ ok: true }) } as any,
    ));
    expect(delivery.enqueue).toHaveBeenCalledTimes(1);
    expect(factory.create).toHaveBeenCalledWith(
      expect.objectContaining({ path, method: 'PATCH' }),
      expect.objectContaining({ semanticAction }),
    );
  });

  it('keeps a system-log mutation excluded when it has no explicit audit metadata', async () => {
    const { interceptor, delivery } = createInterceptor();
    await lastValueFrom(interceptor.intercept(
      createContext({
        method: 'PATCH',
        originalUrl: '/api/system-logs/errors/backend/8/status',
      }),
      { handle: () => of({ ok: true }) } as any,
    ));
    expect(delivery.enqueue).not.toHaveBeenCalled();
  });

  it('keeps GET log queries excluded even when explicit audit metadata exists', async () => {
    const { interceptor, delivery } = createInterceptor({
      module: 'system-logs', action: 'OTHER', semanticAction: 'QUERY_LOGS',
      targetType: 'ManagedLog', critical: false,
    });
    await lastValueFrom(interceptor.intercept(
      createContext({ method: 'GET', originalUrl: '/api/system-logs/operations' }),
      { handle: () => of({ list: [] }) } as any,
    ));
    expect(delivery.enqueue).not.toHaveBeenCalled();
  });

  it('honors explicit audit exclusion metadata for public log intake endpoints', async () => {
    const { interceptor, delivery } = createInterceptor(undefined, true);
    await lastValueFrom(interceptor.intercept(
      createContext({
        method: 'POST',
        originalUrl: '/api/observability/frontend-errors',
        body: { message: 'must-not-enter-audit' },
      }),
      { handle: () => of({ accepted: true }) } as any,
    ));
    expect(delivery.enqueue).not.toHaveBeenCalled();
  });

  it('does not enqueue critical audit because it must be transactionally appended to outbox', async () => {
    const { interceptor, delivery } = createInterceptor({
      module: 'users', action: 'UPDATE', semanticAction: 'RESET_PASSWORD',
      targetType: 'user', critical: true,
    });
    await lastValueFrom(interceptor.intercept(
      createContext({ method: 'PATCH', originalUrl: '/api/users/12/password' }),
      { handle: () => of({ ok: true }) } as any,
    ));
    expect(delivery.enqueue).not.toHaveBeenCalled();
  });

  it('does not let audit delivery or logging failure alter the business result or error', async () => {
    const { interceptor, delivery } = createInterceptor();
    delivery.enqueue.mockRejectedValue(new Error('all audit stores down'));
    const result = { ok: true };
    await expect(lastValueFrom(interceptor.intercept(
      createContext({ method: 'PATCH', originalUrl: '/api/users/12' }),
      { handle: () => of(result) } as any,
    ))).resolves.toBe(result);
  });
});
