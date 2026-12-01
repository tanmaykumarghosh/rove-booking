import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Response } from 'express';

/**
 * Normalises every error to { error: { code, message } } and makes sure
 * unexpected failures never leak stack traces, SQL or customer data.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Error');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse() as any;
      if (body?.error?.code) return res.status(status).json(body);
      return res.status(status).json({
        error: { code: status === 404 ? 'NOT_FOUND' : 'BAD_REQUEST', message: typeof body === 'string' ? body : body?.message ?? 'Request failed.' },
      });
    }
    // Log only the error class + message, never request bodies (they contain names/emails).
    const err = exception as Error;
    this.logger.error(`${err?.name ?? 'Error'}: ${err?.message ?? 'unknown'}`);
    return res.status(500).json({
      error: { code: 'SERVER_ERROR', message: 'Something went wrong on our side. Nothing was booked — please try again.' },
    });
  }
}
