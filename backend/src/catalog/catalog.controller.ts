import { Controller, Get, Header } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

@Controller()
export class CatalogController {
  constructor(private readonly db: DatabaseService) {}

  @Get('health')
  health() {
    return { ok: true };
  }

  @Get('services')
  async services() {
    const rows = await this.db.query(
      `SELECT id, name, summary, includes, price_paise, duration_minutes FROM services ORDER BY sort_order`,
    );
    return {
      services: rows.map((r) => ({
        id: r.id,
        name: r.name,
        summary: r.summary,
        includes: r.includes,
        pricePaise: r.price_paise,
        durationMinutes: r.duration_minutes,
        feeNote: 'Fixed diagnostic fee. Repair cost is quoted separately before any work begins.',
      })),
    };
  }

  /** Upcoming appointments with availability. Never includes who booked them. */
  @Get('slots')
  @Header('Cache-Control', 'no-store')
  async slots() {
    const rows = await this.db.query(
      `SELECT s.id, s.starts_at, s.ends_at,
              NOT EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id = s.id AND b.status = 'confirmed') AS available
         FROM slots s
        WHERE s.starts_at > now()
        ORDER BY s.starts_at`,
    );
    return {
      timezone: process.env.SHOP_TIMEZONE ?? 'Asia/Kolkata',
      serverTime: new Date().toISOString(),
      slots: rows.map((r) => ({ id: r.id, startsAt: r.starts_at, endsAt: r.ends_at, available: r.available })),
    };
  }
}
