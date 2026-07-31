import { Registry } from 'prom-client';
import { MetricsService } from './metrics.service';

describe('MetricsService', () => {
  let register: Registry;
  let metrics: MetricsService;

  beforeEach(() => {
    register = new Registry();
    metrics = new MetricsService(register);
  });

  it('records HTTP duration with a normalized, low-cardinality label set', async () => {
    metrics.observeHttp({
      method: 'GET',
      route: '/users/:id',
      statusCode: 200,
      durationMs: 12,
    });

    const output = await register.metrics();
    expect(output).toContain('http_server_duration_ms');
    expect(output).toContain('method="GET"');
    expect(output).toContain('route="/users/:id"');
    expect(output).toContain('status_class="2xx"');
    expect(output).not.toContain('requestId');
    expect(output).not.toContain('traceId');
    expect(output).not.toContain('tenantId');
    expect(output).not.toContain('userId');
  });

  it('removes query strings and raw URL identifiers from route labels', async () => {
    const requestId = 'b89180af-b7a9-4f56-9337-f10ac933932d';
    metrics.observeHttp({
      method: 'get',
      route: `/users/42/sessions/${requestId}?requestId=${requestId}`,
      statusCode: 404,
      durationMs: 5,
    });

    const output = await register.metrics();
    expect(output).toContain('route="/users/:id/sessions/:id"');
    expect(output).not.toContain('42');
    expect(output).not.toContain(requestId);
  });

  it('records audit, job, alert, and bounded error counters', async () => {
    metrics.recordAudit({ module: 'users', action: 'RESET_PASSWORD', success: true });
    metrics.recordJob({ jobName: 'log-retention', success: false });
    metrics.recordAlert({ action: 'FIRING' });
    metrics.recordError({ errorClass: 'PrismaClientKnownRequestError: private details' });

    const output = await register.metrics();
    expect(output).toContain('audit_events_total');
    expect(output).toContain('job_executions_total');
    expect(output).toContain('alert_events_total');
    expect(output).toContain('application_errors_total');
    expect(output).toContain('error_class="DATABASE"');
    expect(output).not.toContain('private details');
  });

  it('bounds dynamic label cardinality instead of accepting unlimited values', async () => {
    for (let index = 0; index < 110; index += 1) {
      metrics.recordJob({ jobName: `job-${index}`, success: true });
    }

    const output = await register.metrics();
    expect(output).toContain('job_name="other"');
  });
});
