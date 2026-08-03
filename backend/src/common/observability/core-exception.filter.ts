import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import {
  buildExceptionEvent,
  writeExceptionResponse,
} from './global-exception.filter';
import { RequestContextService } from './request-context.service';
import { StructuredLoggerService } from './structured-logger.service';

@Catch()
export class CoreExceptionFilter implements ExceptionFilter {
  constructor(
    private readonly requestContext: RequestContextService,
    private readonly logger: StructuredLoggerService,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest();
    const response = http.getResponse();
    const event = buildExceptionEvent(exception, request, this.requestContext.get());

    try {
      this.logger.error(event);
    } catch {
      // 日志故障不得覆盖异常响应。
    }
    writeExceptionResponse(response, event, exception);
  }
}
