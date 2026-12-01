import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';

/** Access log that redacts private booking tokens from paths and never logs bodies. */
export function redactPath(url: string): string {
  return url.replace(/(\/bookings\/)([^/?#]+)/, (_m, prefix) => `${prefix}[redacted]`);
}

@Injectable()
export class RequestLoggerMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');
  use(req: Request, res: Response, next: NextFunction) {
    const start = Date.now();
    res.on('finish', () => {
      if (process.env.NODE_ENV === 'test') return;
      this.logger.log(`${req.method} ${redactPath(req.originalUrl)} ${res.statusCode} ${Date.now() - start}ms`);
    });
    next();
  }
}
