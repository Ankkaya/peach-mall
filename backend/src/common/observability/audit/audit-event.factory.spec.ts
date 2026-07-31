import { LogAction } from '@prisma/client';
import { RequestContextService } from '../request-context.service';
import { SensitiveDataSanitizer } from '../sensitive-data-sanitizer';
import { AuditEventFactory } from './audit-event.factory';
import { JsonDiffService } from './json-diff.service';
import { AuditMetadata } from './audit.types';

describe('AuditEventFactory', () => {
  it('creates a semantic, correlated and sanitized audit envelope', () => {
    const passwordCanary = ['canary', 'password'].join('-');
    const context = new RequestContextService();
    const sanitizer = new SensitiveDataSanitizer();
    const factory = new AuditEventFactory(
      context,
      sanitizer,
      new JsonDiffService(sanitizer),
    );
    const metadata: AuditMetadata = {
      module: 'users',
      action: LogAction.UPDATE,
      semanticAction: 'RESET_PASSWORD',
      targetType: 'user',
      targetId: 'params.id',
      captureDiff: false,
      critical: true,
    };

    const envelope = context.run({
      requestId: 'request-1',
      traceId: 'trace-1',
      actorDomain: 'TENANT',
      tenantId: 7,
      userId: 9,
      username: 'admin',
      application: 'test',
      environment: 'test',
      version: '1',
      instanceId: 'jest',
    }, () => factory.create({
      success: true,
      params: { id: '12' },
      afterValue: { password: passwordCanary, displayName: 'Safe' },
    }, metadata));

    expect(envelope).toEqual(expect.objectContaining({
      eventId: expect.any(String),
      semanticAction: 'RESET_PASSWORD',
      actorDomain: 'TENANT',
      tenantId: 7,
      actorId: 9,
      requestId: 'request-1',
      traceId: 'trace-1',
      targetId: '12',
      success: true,
    }));
    expect(JSON.stringify(envelope)).not.toContain(passwordCanary);
  });

  it('bounds captured values before they become queue payload fields', () => {
    const sanitizer = new SensitiveDataSanitizer();
    const factory = new AuditEventFactory(
      new RequestContextService(),
      sanitizer,
      new JsonDiffService(sanitizer),
    );
    const event = factory.create({
      requestId: 'request-2',
      actorDomain: 'SYSTEM',
      success: true,
      afterValue: { value: 'x'.repeat(20_000) },
    }, {
      module: 'jobs',
      action: LogAction.UPDATE,
      semanticAction: 'RUN_JOB',
      targetType: 'job',
      captureDiff: true,
    });

    expect(Buffer.byteLength(JSON.stringify(event.afterValue), 'utf8')).toBeLessThanOrEqual(16 * 1024);
    expect(event.truncated).toBe(true);
    expect(event.originalBytes).toBeGreaterThan(16 * 1024);
  });

  it('never carries a tenant id into a platform critical event', () => {
    const context = new RequestContextService();
    const sanitizer = new SensitiveDataSanitizer();
    const factory = new AuditEventFactory(context, sanitizer, new JsonDiffService(sanitizer));
    const event = context.run({
      requestId: 'request-platform',
      actorDomain: 'TENANT',
      tenantId: 7,
      application: 'test',
      environment: 'test',
      version: '1',
      instanceId: 'jest',
    }, () => factory.create({
      actorDomain: 'PLATFORM',
      tenantId: 99,
      success: true,
    }, {
      module: 'saas-tenants',
      action: LogAction.UPDATE,
      semanticAction: 'TENANT_BYPASS',
      targetType: 'Tenant',
      critical: true,
    }));

    expect(event.actorDomain).toBe('PLATFORM');
    expect(event.tenantId).toBeUndefined();
    expect(event.actorId).toBeUndefined();
  });
});
