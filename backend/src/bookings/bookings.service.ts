import { HttpStatus, Injectable } from '@nestjs/common';
import { DatabaseService, uniqueViolation } from '../database/database.service';
import { ApiError } from '../common/api-error';
import { deriveToken, hashToken, newNonce, newReference, sha256 } from '../common/tokens';
import { CreateBookingDto } from './create-booking.dto';
import { randomUUID } from 'crypto';

interface BookingRow {
  id: string;
  reference: string;
  status: 'confirmed' | 'cancelled';
  token_nonce: string;
  request_fingerprint: string;
  customer_name: string;
  customer_email: string;
  price_paise: number;
  duration_minutes: number;
  created_at: Date;
  cancelled_at: Date | null;
  service_id: string;
  service_name: string;
  starts_at: Date;
  ends_at: Date;
}

const SELECT_BOOKING = `
  SELECT b.id, b.reference, b.status, b.token_nonce, b.request_fingerprint, b.customer_name, b.customer_email,
         b.price_paise, b.duration_minutes, b.created_at, b.cancelled_at,
         sv.id AS service_id, sv.name AS service_name, s.starts_at, s.ends_at
    FROM bookings b
    JOIN slots s ON s.id = b.slot_id
    JOIN services sv ON sv.id = b.service_id`;

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  return `${local.slice(0, 1)}${'•'.repeat(Math.max(2, Math.min(local.length - 1, 6)))}@${domain}`;
}

@Injectable()
export class BookingsService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Create a booking.
   * Correctness does NOT depend on the pre-checks below; they only produce friendlier errors.
   * The guarantees come from two unique indexes:
   *   - bookings_one_confirmed_per_slot  -> two customers can never both hold a slot
   *   - bookings_idempotency_key_key     -> a retried/double-clicked request can never create a second row
   */
  async create(dto: CreateBookingDto, idempotencyKey: string) {
    const fingerprint = sha256(JSON.stringify([dto.serviceId, dto.slotId, dto.name, dto.email]));

    const replay = await this.findReplay(idempotencyKey, fingerprint);
    if (replay) return replay;

    const [service] = await this.db.query(`SELECT id, price_paise, duration_minutes FROM services WHERE id = $1`, [dto.serviceId]);
    if (!service) throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'UNKNOWN_SERVICE', 'That service doesn’t exist. Please choose one of the listed services.', { field: 'serviceId' });

    const [slot] = await this.db.query(`SELECT id, starts_at, starts_at > now() AS is_future FROM slots WHERE id = $1`, [dto.slotId]);
    if (!slot) throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'UNKNOWN_SLOT', 'That appointment time doesn’t exist. Please pick another time.', { field: 'slotId' });
    if (!slot.is_future) throw await this.slotUnavailable('SLOT_IN_PAST', 'That appointment time has already passed.', dto.slotId);

    for (let attempt = 0; attempt < 3; attempt++) {
      const id = randomUUID();
      const nonce = newNonce();
      const token = deriveToken(id, nonce);
      try {
        // Price and duration are copied from the services table, never from the request.
        await this.db.query(
          `INSERT INTO bookings (id, reference, slot_id, service_id, customer_name, customer_email,
                                 price_paise, duration_minutes, token_nonce, token_hash, idempotency_key, request_fingerprint)
           SELECT $1, $2, s.id, sv.id, $5, $6, sv.price_paise, sv.duration_minutes, $7, $8, $9, $10
             FROM slots s, services sv
            WHERE s.id = $3 AND sv.id = $4 AND s.starts_at > now()`,
          [id, newReference(), dto.slotId, dto.serviceId, dto.name, dto.email, nonce, hashToken(token), idempotencyKey, fingerprint],
        );
        const booking = await this.findByTokenHash(hashToken(token));
        if (!booking) throw await this.slotUnavailable('SLOT_IN_PAST', 'That appointment time has just passed.', dto.slotId);
        return { created: true, token, booking: this.toView(booking) };
      } catch (err) {
        const constraint = uniqueViolation(err);
        if (constraint === 'bookings_one_confirmed_per_slot') {
          // Someone else committed first. Could it have been *this same request* retried in parallel?
          const sameRequest = await this.findReplay(idempotencyKey, fingerprint);
          if (sameRequest) return sameRequest;
          throw await this.slotUnavailable('SLOT_TAKEN', 'Someone just booked that time. Your details are saved — pick another time below.', dto.slotId);
        }
        if (constraint === 'bookings_idempotency_key_key') {
          const sameRequest = await this.findReplay(idempotencyKey, fingerprint);
          if (sameRequest) return sameRequest;
        }
        if (constraint === 'bookings_reference_key') continue; // astronomically rare; just retry
        throw err;
      }
    }
    throw new Error('Could not allocate a booking reference');
  }

  async getByToken(token: string) {
    const booking = await this.findByTokenHash(hashToken(token));
    if (!booking) throw this.notFound();
    return { booking: this.toView(booking) };
  }

  /** Idempotent: cancelling an already-cancelled booking returns its current state. */
  async cancel(token: string) {
    const tokenHash = hashToken(token);
    const updated = await this.db.query(
      `UPDATE bookings b SET status = 'cancelled', cancelled_at = now()
         FROM slots s
        WHERE b.token_hash = $1 AND b.slot_id = s.id AND b.status = 'confirmed' AND s.starts_at > now()
        RETURNING b.id`,
      [tokenHash],
    );
    const booking = await this.findByTokenHash(tokenHash);
    if (!booking) throw this.notFound();
    if (!updated.length && booking.status === 'confirmed') {
      throw new ApiError(HttpStatus.CONFLICT, 'BOOKING_STARTED', 'This appointment has already started, so it can no longer be cancelled online.');
    }
    return { booking: this.toView(booking) };
  }

  private async findReplay(idempotencyKey: string, fingerprint: string) {
    const [row] = await this.db.query<BookingRow>(`${SELECT_BOOKING} WHERE b.idempotency_key = $1`, [idempotencyKey]);
    if (!row) return null;
    if (row.request_fingerprint !== fingerprint) {
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'IDEMPOTENCY_KEY_REUSED', 'This request key was already used for a different booking. Refresh the page and try again.');
    }
    return { created: false, token: deriveToken(row.id, row.token_nonce), booking: this.toView(row) };
  }

  private async findByTokenHash(tokenHash: string) {
    const [row] = await this.db.query<BookingRow>(`${SELECT_BOOKING} WHERE b.token_hash = $1`, [tokenHash]);
    return row ?? null;
  }

  /** 409 with the nearest available alternatives so the customer can recover in one click. */
  private async slotUnavailable(code: string, message: string, slotId: string) {
    const alternatives = await this.db.query(
      `SELECT s.id, s.starts_at, s.ends_at
         FROM slots s
        WHERE s.starts_at > now() AND s.id <> $1
          AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id = s.id AND b.status = 'confirmed')
        ORDER BY abs(extract(epoch FROM s.starts_at - (SELECT starts_at FROM slots WHERE id = $1)))
        LIMIT 3`,
      [slotId],
    );
    return new ApiError(HttpStatus.CONFLICT, code, message, {
      field: 'slotId',
      alternatives: alternatives
        .map((a) => ({ id: a.id, startsAt: a.starts_at, endsAt: a.ends_at }))
        .sort((a, b) => +new Date(a.startsAt) - +new Date(b.startsAt)),
    });
  }

  private notFound() {
    // Same response for "never existed" and "wrong token": no oracle for guessing.
    return new ApiError(HttpStatus.NOT_FOUND, 'BOOKING_NOT_FOUND', 'We couldn’t find a booking for this link. Check that you copied the whole link.');
  }

  private toView(b: BookingRow) {
    const started = new Date(b.starts_at).getTime() <= Date.now();
    return {
      reference: b.reference,
      status: b.status,
      cancellable: b.status === 'confirmed' && !started,
      service: { id: b.service_id, name: b.service_name, pricePaise: b.price_paise, durationMinutes: b.duration_minutes },
      slot: { startsAt: b.starts_at, endsAt: b.ends_at },
      customer: { name: b.customer_name, emailMasked: maskEmail(b.customer_email) },
      createdAt: b.created_at,
      cancelledAt: b.cancelled_at,
    };
  }
}
