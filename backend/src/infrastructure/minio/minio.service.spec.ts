import { MinioService } from './minio.service';

describe('MinioService public proxy signatures', () => {
  const originalEnvironment = { ...process.env };

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.FILE_BASE_URL = 'https://files.example.test';
    process.env.FILE_PROXY_SIGNING_SECRET = 'test-file-proxy-secret-at-least-thirty-two';
  });

  afterAll(() => {
    process.env = originalEnvironment;
  });

  it('signs a tenant object URL and binds the signature to the exact key', () => {
    const service = new MinioService();
    const url = new URL(service.getStoredFileProxyUrl('tenants/7/products/apple.png'));
    const filename = url.searchParams.get('filename')!;
    const signature = url.searchParams.get('signature')!;

    expect(filename).toBe('tenants/7/products/apple.png');
    expect(signature).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(service.verifyStoredFileProxySignature(filename, signature)).toBe(true);
    expect(service.verifyStoredFileProxySignature(
      'tenants/8/products/apple.png',
      signature,
    )).toBe(false);
  });

  it('allows signed shared icons but never exposes archive or traversal keys', () => {
    const service = new MinioService();
    expect(service.getStoredFileProxyUrl(
      'icons/default/material-symbols/settings.svg',
    )).toContain('signature=');
    expect(() => service.getStoredFileProxyUrl(
      'log-archives/prod/TENANT/7/operation/2026/01/private.gz',
    )).toThrow('不允许通过公共代理访问');
    expect(() => service.getStoredFileProxyUrl(
      'tenants/7/../8/private.png',
    )).toThrow('不允许通过公共代理访问');
  });

  it('requires a deployment-grade signing secret in staging and production', () => {
    process.env.NODE_ENV = 'production';
    process.env.FILE_PROXY_SIGNING_SECRET = 'short';
    expect(() => new MinioService()).toThrow('至少 32 个字符');
  });
});
