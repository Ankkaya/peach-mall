import { Injectable, LoggerService } from '@nestjs/common';
import pino, { Logger } from 'pino';
import { RequestContextService } from './request-context.service';
import { SensitiveDataSanitizer } from './sensitive-data-sanitizer';

type LogLevel = 'info' | 'error' | 'warn' | 'debug' | 'trace' | 'fatal';

@Injectable()
export class StructuredLoggerService implements LoggerService {
  private readonly logger: Logger;

  constructor(
    private readonly requestContext: RequestContextService,
    private readonly sanitizer: SensitiveDataSanitizer,
  ) {
    this.logger = pino({
      level: process.env.LOG_LEVEL || 'info',
      base: {
        application: process.env.OTEL_SERVICE_NAME
          || process.env.APPLICATION_NAME
          || 'platform-template-backend',
        environment: process.env.NODE_ENV || 'development',
        version: process.env.APP_VERSION || process.env.npm_package_version || 'unknown',
        instanceId: process.env.INSTANCE_ID || process.env.HOSTNAME || 'local',
      },
      timestamp: pino.stdTimeFunctions.isoTime,
    });
  }

  log(message: any, ...optionalParams: any[]): void {
    this.write('info', message, optionalParams);
  }

  error(message: any, ...optionalParams: any[]): void {
    this.write('error', message, optionalParams);
  }

  warn(message: any, ...optionalParams: any[]): void {
    this.write('warn', message, optionalParams);
  }

  debug(message: any, ...optionalParams: any[]): void {
    this.write('debug', message, optionalParams);
  }

  verbose(message: any, ...optionalParams: any[]): void {
    this.write('trace', message, optionalParams);
  }

  fatal(message: any, ...optionalParams: any[]): void {
    this.write('fatal', message, optionalParams);
  }

  private write(level: LogLevel, message: unknown, optionalParams: unknown[]): void {
    const safeMessage = this.sanitizer.sanitize(message);
    const safeParams = this.sanitizer.sanitize(optionalParams);
    const messageText = typeof safeMessage === 'string'
      ? safeMessage
      : typeof safeMessage === 'object' && safeMessage !== null
        && 'message' in safeMessage && typeof safeMessage.message === 'string'
          ? safeMessage.message
          : safeMessage === undefined
            ? undefined
            : String(safeMessage);
    const fields = {
      ...this.requestContext.get(),
      ...(typeof safeMessage === 'object' && safeMessage !== null
        ? { data: safeMessage }
        : {}),
      ...(optionalParams.length > 0 ? { parameters: safeParams } : {}),
    };

    this.logger[level](fields, messageText);
  }
}
