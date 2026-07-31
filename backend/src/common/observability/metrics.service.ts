import { Inject, Injectable } from '@nestjs/common';
import {
  Counter,
  Histogram,
  Registry,
} from 'prom-client';

export const PROMETHEUS_REGISTRY = Symbol('PROMETHEUS_REGISTRY');

const MAX_DYNAMIC_LABEL_VALUES = 100;
const LABEL_VALUE_PATTERN = /^[A-Za-z0-9_.:-]{1,80}$/;
const ROUTE_ID_PATTERNS = [
  /^\d+$/,
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  /^[0-9a-f]{16,}$/i,
  /^[A-Za-z0-9_-]{24,}$/,
];

const HTTP_METHODS = new Set([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);

const ERROR_CLASSES = [
  ['VALIDATION', /validation|badrequest/i],
  ['DATABASE', /prisma|postgres|database|query/i],
  ['REDIS', /redis|ioredis/i],
  ['TIMEOUT', /timeout|abort/i],
  ['NETWORK', /network|socket|econn|dns/i],
  ['AUTHENTICATION', /unauthorized|authentication|jwt/i],
  ['AUTHORIZATION', /forbidden|authorization|permission/i],
] as const;

class BoundedLabelValues {
  private readonly values = new Set<string>();

  constructor(private readonly limit = MAX_DYNAMIC_LABEL_VALUES) {}

  accept(value: string): string {
    if (this.values.has(value)) {
      return value;
    }

    if (this.values.size >= this.limit) {
      return 'other';
    }

    this.values.add(value);
    return value;
  }
}

export interface ObserveHttpInput {
  method: string;
  route: string;
  statusCode: number;
  durationMs: number;
}

export interface RecordAuditInput {
  module: string;
  action: string;
  success: boolean;
}

export interface RecordJobInput {
  jobName: string;
  success: boolean;
}

export interface RecordAlertInput {
  action: string;
}

export interface RecordErrorInput {
  errorClass: string;
}

@Injectable()
export class MetricsService {
  private readonly routeLabels = new BoundedLabelValues();
  private readonly moduleLabels = new BoundedLabelValues();
  private readonly actionLabels = new BoundedLabelValues();
  private readonly jobLabels = new BoundedLabelValues();

  private readonly httpDuration: Histogram<'method' | 'route' | 'status_class'>;
  private readonly auditEvents: Counter<'module' | 'action'>;
  private readonly auditFailures: Counter<'module' | 'action'>;
  private readonly jobExecutions: Counter<'job_name'>;
  private readonly jobFailures: Counter<'job_name'>;
  private readonly alertEvents: Counter<'action'>;
  private readonly applicationErrors: Counter<'error_class'>;

  constructor(
    @Inject(PROMETHEUS_REGISTRY)
    private readonly register: Registry,
  ) {
    this.httpDuration = new Histogram({
      name: 'http_server_duration_ms',
      help: 'HTTP server request duration in milliseconds.',
      labelNames: ['method', 'route', 'status_class'],
      buckets: [5, 10, 25, 50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000],
      registers: [register],
    });
    this.auditEvents = this.counter(
      'audit_events_total',
      'Audit events durably accepted by the application.',
      ['module', 'action'],
    );
    this.auditFailures = this.counter(
      'audit_failures_total',
      'Failed audit events durably accepted by the application.',
      ['module', 'action'],
    );
    this.jobExecutions = this.counter(
      'job_executions_total',
      'Managed job execution attempts.',
      ['job_name'],
    );
    this.jobFailures = this.counter(
      'job_failures_total',
      'Failed managed job execution attempts.',
      ['job_name'],
    );
    this.alertEvents = this.counter(
      'alert_events_total',
      'Alert lifecycle events accepted by the application.',
      ['action'],
    );
    this.applicationErrors = this.counter(
      'application_errors_total',
      'Application errors grouped into a bounded error class.',
      ['error_class'],
    );
  }

  get contentType(): string {
    return this.register.contentType;
  }

  metrics(): Promise<string> {
    return this.register.metrics();
  }

  observeHttp(input: ObserveHttpInput): void {
    const method = this.normalizeMethod(input.method);
    const route = this.routeLabels.accept(this.normalizeRoute(input.route));
    const statusClass = this.statusClass(input.statusCode);
    const durationMs = Number.isFinite(input.durationMs)
      ? Math.max(0, input.durationMs)
      : 0;

    this.httpDuration.observe({ method, route, status_class: statusClass }, durationMs);
  }

  recordAudit(input: RecordAuditInput): void {
    const labels = {
      module: this.moduleLabels.accept(this.normalizeCodeLabel(input.module)),
      action: this.actionLabels.accept(this.normalizeCodeLabel(input.action)),
    };
    this.auditEvents.inc(labels);
    if (!input.success) {
      this.auditFailures.inc(labels);
    }
  }

  recordJob(input: RecordJobInput): void {
    const labels = {
      job_name: this.jobLabels.accept(this.normalizeCodeLabel(input.jobName)),
    };
    this.jobExecutions.inc(labels);
    if (!input.success) {
      this.jobFailures.inc(labels);
    }
  }

  recordAlert(input: RecordAlertInput): void {
    this.alertEvents.inc({
      action: this.actionLabels.accept(this.normalizeCodeLabel(input.action)),
    });
  }

  recordError(input: RecordErrorInput): void {
    this.applicationErrors.inc({
      error_class: this.normalizeErrorClass(input.errorClass),
    });
  }

  private counter<T extends string>(
    name: string,
    help: string,
    labelNames: readonly T[],
  ): Counter<T> {
    return new Counter({ name, help, labelNames, registers: [this.register] });
  }

  private normalizeMethod(method: string): string {
    const normalized = String(method || '').toUpperCase();
    return HTTP_METHODS.has(normalized) ? normalized : 'OTHER';
  }

  private normalizeRoute(route: string): string {
    const path = String(route || '').split(/[?#]/, 1)[0];
    if (!path.startsWith('/') || path.length > 512) {
      return 'unknown';
    }

    const segments = path
      .split('/')
      .slice(0, 12)
      .map((segment) => {
        if (!segment) {
          return segment;
        }
        if (segment.startsWith(':') || segment === '*') {
          return segment;
        }
        return ROUTE_ID_PATTERNS.some((pattern) => pattern.test(segment))
          ? ':id'
          : segment.replace(/[^A-Za-z0-9_.~-]/g, '_').slice(0, 80);
      });

    return segments.join('/') || '/';
  }

  private statusClass(statusCode: number): string {
    if (!Number.isInteger(statusCode) || statusCode < 100 || statusCode > 599) {
      return 'unknown';
    }
    return `${Math.floor(statusCode / 100)}xx`;
  }

  private normalizeCodeLabel(value: string): string {
    const normalized = String(value || '').trim();
    return LABEL_VALUE_PATTERN.test(normalized) ? normalized : 'unknown';
  }

  private normalizeErrorClass(value: string): string {
    const errorClass = String(value || '');
    const matched = ERROR_CLASSES.find(([, pattern]) => pattern.test(errorClass));
    return matched?.[0] || 'UNKNOWN';
  }
}
