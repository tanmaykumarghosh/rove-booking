import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';
import { CatalogController } from './catalog/catalog.controller';
import { BookingsController } from './bookings/bookings.controller';
import { BookingsService } from './bookings/bookings.service';
import { RequestLoggerMiddleware } from './common/request-logger.middleware';

@Module({
  imports: [DatabaseModule],
  controllers: [CatalogController, BookingsController],
  providers: [BookingsService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestLoggerMiddleware).forRoutes('*path');
  }
}
