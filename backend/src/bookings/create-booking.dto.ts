import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, IsUUID, Length, MaxLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);

/**
 * The ONLY fields a customer controls. Price, duration and status are not here:
 * the global ValidationPipe rejects any extra property (forbidNonWhitelisted).
 */
export class CreateBookingDto {
  @IsString({ message: 'Choose a service.' })
  @IsNotEmpty({ message: 'Choose a service.' })
  @MaxLength(64)
  serviceId: string;

  @IsUUID('4', { message: 'Choose an appointment time.' })
  slotId: string;

  @Transform(trim)
  @IsString({ message: 'Enter your name.' })
  @Length(2, 80, { message: 'Enter your name (2–80 characters).' })
  name: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: 'Enter an email like name@example.com.' })
  @MaxLength(254, { message: 'That email is too long.' })
  email: string;
}
