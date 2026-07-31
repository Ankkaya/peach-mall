import {
  Body,
  Controller,
  Headers,
  Post,
  Req,
  SetMetadata,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { EXCLUDE_ACCESS_LOG_KEY, EXCLUDE_AUDIT_LOG_KEY } from '@/common/observability/metrics.controller';
import { FrontendErrorEventDto } from './dto/frontend-error-event.dto';
import { FrontendErrorLogService } from './frontend-error-log.service';

@SetMetadata(EXCLUDE_ACCESS_LOG_KEY, true)
@SetMetadata(EXCLUDE_AUDIT_LOG_KEY, true)
@Controller('observability')
export class FrontendErrorController {
  constructor(private readonly frontendErrors: FrontendErrorLogService) {}

  @Post('frontend-errors')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
  async receive(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() event: FrontendErrorEventDto,
    @Req() request?: any,
  ): Promise<{ accepted: true }> {
    const appId = firstHeader(headers['x-observability-app-id']) || '';
    const origin = firstHeader(headers.origin);
    const rawBytes = Buffer.isBuffer(request?.rawBody)
      ? request.rawBody.length
      : Buffer.byteLength(JSON.stringify(event), 'utf8');
    const originalEvent = Buffer.isBuffer(request?.rawBody)
      ? parseOriginalEvent(request.rawBody)
      : event;
    const ip = String(request?.ip || request?.socket?.remoteAddress || 'unknown').slice(0, 128);
    await this.frontendErrors.ingest({
      appId,
      origin,
      ip,
      rawBytes,
      event: originalEvent as FrontendErrorEventDto,
    });
    return { accepted: true };
  }
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseOriginalEvent(rawBody: Buffer): unknown {
  try {
    return JSON.parse(rawBody.toString('utf8'));
  } catch {
    return {};
  }
}
