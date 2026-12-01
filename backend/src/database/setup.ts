import { readFileSync } from 'fs';
import { join } from 'path';
import { Pool } from 'pg';

const SHOP_TZ_OFFSET_MINUTES = 330; // Asia/Kolkata is UTC+05:30 all year (no DST)

export const SERVICES = [
  {
    id: 'phone-diagnosis',
    name: 'Phone diagnosis',
    summary:
      'For phones that won’t charge, drain fast, have a cracked or flickering screen, or got wet. We find the fault and tell you exactly what the repair will cost.',
    includes: ['Full hardware and software check', 'Written repair quote before any work starts', 'Your data stays on the device'],
    price_paise: 29900,
    duration_minutes: 30,
    sort_order: 1,
  },
  {
    id: 'laptop-diagnosis',
    name: 'Laptop diagnosis',
    summary:
      'For laptops that won’t boot, overheat, run slowly, or have keyboard, screen or battery trouble. We pinpoint the cause and quote the repair.',
    includes: ['Boot, thermal, battery and storage checks', 'Written repair quote before any work starts', 'Bring your charger if you can'],
    price_paise: 49900,
    duration_minutes: 30,
    sort_order: 2,
  },
];

/** Six non-overlapping 30-minute appointments, two per day, on the next three shop days. */
export function seedSlotTimes(now = new Date()): { startsAt: Date; endsAt: Date }[] {
  const shopNow = new Date(now.getTime() + SHOP_TZ_OFFSET_MINUTES * 60_000); // wall-clock in IST, read via UTC getters
  const times: [number, number][][] = [
    [[10, 30], [15, 0]],
    [[11, 0], [16, 30]],
    [[10, 0], [13, 30]],
  ];
  const out: { startsAt: Date; endsAt: Date }[] = [];
  times.forEach((dayTimes, i) => {
    for (const [h, m] of dayTimes) {
      const utcMs =
        Date.UTC(shopNow.getUTCFullYear(), shopNow.getUTCMonth(), shopNow.getUTCDate() + i + 1, h, m) -
        SHOP_TZ_OFFSET_MINUTES * 60_000;
      out.push({ startsAt: new Date(utcMs), endsAt: new Date(utcMs + 30 * 60_000) });
    }
  });
  return out;
}

export async function migrate(pool: Pool, { reset = false } = {}) {
  const dir = join(__dirname, '..', '..', 'db');
  if (reset) await pool.query(readFileSync(join(dir, 'reset.sql'), 'utf8'));
  await pool.query(readFileSync(join(dir, 'schema.sql'), 'utf8'));
}

/** Upserts services; inserts slots only on first setup (when the slots table is empty). */
export async function seed(pool: Pool, now = new Date()): Promise<{ slotsInserted: number }> {
  for (const s of SERVICES) {
    await pool.query(
      `INSERT INTO services (id, name, summary, includes, price_paise, duration_minutes, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, summary=EXCLUDED.summary, includes=EXCLUDED.includes,
         price_paise=EXCLUDED.price_paise, duration_minutes=EXCLUDED.duration_minutes, sort_order=EXCLUDED.sort_order`,
      [s.id, s.name, s.summary, s.includes, s.price_paise, s.duration_minutes, s.sort_order],
    );
  }
  const [{ count }] = (await pool.query(`SELECT count(*)::int AS count FROM slots`)).rows;
  if (count > 0) return { slotsInserted: 0 };
  for (const slot of seedSlotTimes(now)) {
    await pool.query(`INSERT INTO slots (starts_at, ends_at) VALUES ($1, $2)`, [slot.startsAt, slot.endsAt]);
  }
  return { slotsInserted: 6 };
}
