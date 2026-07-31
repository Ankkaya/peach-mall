import { Injectable, NestMiddleware } from '@nestjs/common';
import { context, isSpanContextValid, trace } from '@opentelemetry/api';
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { RequestContextService } from './request-context.service';
import { RequestContextData } from './request-context.types';

const REQUEST_ID_HEADER = 'x-request-id';
const RESPONSE_REQUEST_ID_HEADER = 'X-Request-Id';
const VALID_REQUEST_ID = /^[A-Za-z0-9_.:-]{1,128}$/;

type HeaderValue = string | string[] | undefined;

@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  constructor(private readonly requestContext: RequestContextService) {}

  use(request: any, response: any, next: () => void): void {
    const incomingRequestId = this.firstHeaderValue(request.headers?.[REQUEST_ID_HEADER]);
    const requestId = incomingRequestId && VALID_REQUEST_ID.test(incomingRequestId)
      ? incomingRequestId
      : randomUUID();
    const activeSpan = trace.getSpan(context.active());
    const spanContext = activeSpan?.spanContext();
    const hasValidSpan = spanContext ? isSpanContextValid(spanContext) : false;
    const data: RequestContextData = {
      requestId,
      traceId: hasValidSpan ? spanContext?.traceId : undefined,
      spanId: hasValidSpan ? spanContext?.spanId : undefined,
      actorDomain: 'ANONYMOUS',
      application: process.env.OTEL_SERVICE_NAME
        || process.env.APPLICATION_NAME
        || 'platform-template-backend',
      environment: process.env.NODE_ENV || 'development',
      version: process.env.APP_VERSION || process.env.npm_package_version || 'unknown',
      instanceId: process.env.INSTANCE_ID || process.env.HOSTNAME || hostname(),
    };

    request.requestId = requestId;
    try {
      activeSpan?.setAttribute('request.id', requestId);
    } catch {
      // A custom or failed telemetry provider must never block request handling.
    }
    response.setHeader(RESPONSE_REQUEST_ID_HEADER, requestId);
    this.requestContext.run(data, next);
  }

  private firstHeaderValue(value: HeaderValue): string | undefined {
    return Array.isArray(value) ? value[0] : value;
  }
}
