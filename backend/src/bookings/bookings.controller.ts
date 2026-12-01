import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Post, Res } from '@nestjs/common';
import { Response } from 'express';
import { isUUID } from 'class-validator';
import { ApiError } from '../common/api-error';
import { BookingsService } from './bookings.service';
import { CreateBookingDto } from './create-booking.dto';

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{20,128}$/;

@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  /**
   * Requires an Idempotency-Key header (UUID). Same key + same body => same booking (200).
   * First successful create => 201. Same key + different body => 422.
   */
  @Post()
  async create(@Body() dto: CreateBookingDto, @Headers('idempotency-key') key: string | undefined, @Res({ passthrough: true }) res: Response) {
    if (!key || !isUUID(key)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'IDEMPOTENCY_KEY_REQUIRED', 'Missing or invalid Idempotency-Key header (expected a UUID).');
    }
    const result = await this.bookings.create(dto, key.toLowerCase());
    res.status(result.created ? HttpStatus.CREATED : HttpStatus.OK);
    res.setHeader('Cache-Control', 'no-store');
    return { token: result.token, replayed: !result.created, booking: result.booking };
  }

  @Get(':token')
  async get(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return this.bookings.getByToken(this.checkToken(token));
  }

  @Post(':token/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@Param('token') token: string) {
    return this.bookings.cancel(this.checkToken(token));
  }

  private checkToken(token: string) {
    if (!TOKEN_SHAPE.test(token)) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'BOOKING_NOT_FOUND', 'We couldn’t find a booking for this link. Check that you copied the whole link.');
    }
    return token;
  }
}
