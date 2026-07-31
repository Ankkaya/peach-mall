import { UnauthorizedException } from '@nestjs/common';
import { LogDownloadTokenService } from './log-download-token.service';

describe('LogDownloadTokenService', () => {
  const secret = 'test-log-download-secret-with-at-least-32-characters';

  beforeEach(() => {
    process.env.LOG_EXPORT_DOWNLOAD_SECRET = secret;
    process.env.NODE_ENV = 'test';
    jest.restoreAllMocks();
  });

  afterEach(() => {
    process.env.LOG_EXPORT_DOWNLOAD_SECRET = secret;
    process.env.NODE_ENV = 'test';
  });

  it.each([
    ['export', '123e4567-e89b-42d3-a456-426614174000', 'TENANT', 7],
    ['archive', '123e4567-e89b-42d3-a456-426614174001', 'PLATFORM', undefined],
  ] as const)('signs and verifies a scoped %s token', (kind, resourceId, actorDomain, tenantId) => {
    const service = new LogDownloadTokenService();
    const issued = service.issue({ kind, resourceId, actorDomain, tenantId });

    expect(issued.expiresIn).toBe(300);
    expect(service.verify(issued.token, { kind, resourceId })).toEqual({
      kind, resourceId, actorDomain, ...(tenantId === undefined ? {} : { tenantId }),
    });
  });

  it('binds kind, resource, actor domain and tenant without accepting tampering', () => {
    const service = new LogDownloadTokenService();
    const { token } = service.issue({
      kind: 'archive',
      resourceId: '123e4567-e89b-42d3-a456-426614174000',
      actorDomain: 'TENANT',
      tenantId: 7,
    });

    expect(() => service.verify(token, {
      kind: 'export', resourceId: '123e4567-e89b-42d3-a456-426614174000',
    })).toThrow(UnauthorizedException);
    expect(() => service.verify(token, {
      kind: 'archive', resourceId: '123e4567-e89b-42d3-a456-426614174999',
    })).toThrow(UnauthorizedException);
    expect(() => service.verify(`${token}tampered`, {
      kind: 'archive', resourceId: '123e4567-e89b-42d3-a456-426614174000',
    })).toThrow(UnauthorizedException);
    expect(() => service.issue({
      kind: 'archive', resourceId: '123e4567-e89b-42d3-a456-426614174000',
      actorDomain: 'TENANT',
    })).toThrow(UnauthorizedException);
    expect(() => service.issue({
      kind: 'archive', resourceId: '123e4567-e89b-42d3-a456-426614174000',
      actorDomain: 'PLATFORM', tenantId: 7,
    })).toThrow(UnauthorizedException);
  });

  it('rejects expired tokens and validity windows over five minutes', () => {
    const service = new LogDownloadTokenService();
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-07-31T12:00:00Z'));
    const expired = service.issue({
      kind: 'archive', resourceId: '123e4567-e89b-42d3-a456-426614174000', actorDomain: 'PLATFORM',
    }, 1);
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-07-31T12:00:02Z'));
    expect(() => service.verify(expired.token, {
      kind: 'archive', resourceId: '123e4567-e89b-42d3-a456-426614174000',
    })).toThrow(UnauthorizedException);
    expect(() => service.issue({
      kind: 'archive', resourceId: '123e4567-e89b-42d3-a456-426614174000', actorDomain: 'PLATFORM',
    }, 301)).toThrow(UnauthorizedException);
  });

  it('fails closed in production when the independent secret is absent', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.LOG_EXPORT_DOWNLOAD_SECRET;
    expect(() => new LogDownloadTokenService().issue({
      kind: 'archive', resourceId: '123e4567-e89b-42d3-a456-426614174000', actorDomain: 'PLATFORM',
    })).toThrow('LOG_EXPORT_DOWNLOAD_SECRET');
  });
});
