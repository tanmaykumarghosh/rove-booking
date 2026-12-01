import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { HttpExceptionFilter } from './common/http-exception.filter';

/** Shared by main.ts and the e2e tests so tests exercise the real pipeline. */
export function configureApp(app: INestApplication) {
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true, // e.g. a client-sent `pricePaise` is rejected, not silently trusted
      transform: true,
      exceptionFactory: (errors) => {
        const fields: Record<string, string> = {};
        for (const e of errors) {
          fields[e.property] = e.constraints?.whitelistValidation
            ? 'This field can’t be set by the client.'
            : Object.values(e.constraints ?? {})[0] ?? 'Invalid value.';
        }
        return new BadRequestException({
          error: { code: 'VALIDATION_FAILED', message: 'Please fix the highlighted fields.', fields },
        });
      },
    }),
  );
  (app.getHttpAdapter().getInstance() as any).disable?.('x-powered-by');
  return app;
}
