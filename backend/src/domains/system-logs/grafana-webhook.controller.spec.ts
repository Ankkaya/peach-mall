import { ForbiddenException } from '@nestjs/common';
import { GrafanaWebhookController } from './grafana-webhook.controller';

describe('GrafanaWebhookController', () => {
  const alerts = { ingest: jest.fn().mockResolvedValue({ id: 1 }) };
  const payload = {
    status: 'firing',
    alerts: [{
      status: 'firing',
      fingerprint: 'grafana-fingerprint',
      labels: { alertname: 'HighErrorRate', severity: 'critical', actor_domain: 'SYSTEM' },
      annotations: { summary: 'error rate high' },
      startsAt: '2026-07-31T00:00:00.000Z',
      endsAt: '0001-01-01T00:00:00Z',
    }],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.GRAFANA_WEBHOOK_TOKEN = 'x'.repeat(40);
  });

  it('rejects missing, wrong and different-length tokens', async () => {
    const controller = new GrafanaWebhookController(alerts as any);
    await expect(controller.receive({}, payload as any)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.receive({ 'x-observability-webhook-token': 'wrong' }, payload as any))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.receive({ 'x-observability-webhook-token': 'x'.repeat(39) }, payload as any))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('accepts an authenticated FIRING webhook and has no acknowledgement endpoint', async () => {
    const controller = new GrafanaWebhookController(alerts as any);
    await expect(controller.receive(
      { 'x-observability-webhook-token': 'x'.repeat(40) },
      payload as any,
    )).resolves.toEqual({ accepted: 1 });
    expect(alerts.ingest).toHaveBeenCalledWith(expect.objectContaining({ lifecycle: 'FIRING' }));
    expect((controller as any).acknowledge).toBeUndefined();
  });
});
