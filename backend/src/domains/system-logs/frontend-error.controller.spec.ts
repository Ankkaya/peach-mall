import { FrontendErrorController } from './frontend-error.controller';

describe('FrontendErrorController', () => {
  const service = { ingest: jest.fn().mockResolvedValue({ id: 1 }) };
  const controller = new FrontendErrorController(service as any);
  const event = {
    fingerprint: 'a'.repeat(64),
    message: 'boom',
    buildVersion: '1.0.0',
    occurredAt: '2026-07-31T00:00:00.000Z',
  };

  beforeEach(() => jest.clearAllMocks());

  it('passes original raw JSON so the service can reject fields stripped by global pipes', async () => {
    const original = { ...event, context: { arbitrary: true } };
    const rawBody = Buffer.from(JSON.stringify(original));
    await controller.receive(
      { 'x-observability-app-id': 'tenant-admin', origin: 'https://admin.example.com' },
      event,
      { rawBody, ip: '203.0.113.7' },
    );
    expect(service.ingest).toHaveBeenCalledWith(expect.objectContaining({
      rawBytes: rawBody.length,
      event: original,
    }));
  });
});
