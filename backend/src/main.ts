import 'reflect-metadata';
import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';

async function bootstrap() {
  const app = configureApp(await NestFactory.create(AppModule, { logger: ['log', 'warn', 'error'] }));
  app.enableShutdownHooks();
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port, '127.0.0.1');
  Logger.log(`ROVE booking API listening on http://127.0.0.1:${port}`, 'Bootstrap');
}
bootstrap();
