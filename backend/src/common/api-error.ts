import { HttpException, HttpStatus } from '@nestjs/common';

/** Every error the API returns has this shape: { error: { code, message, ...details } }. */
export class ApiError extends HttpException {
  constructor(status: HttpStatus, code: string, message: string, details: Record<string, unknown> = {}) {
    super({ error: { code, message, ...details } }, status);
  }
}
