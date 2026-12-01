import { seedSlotTimes } from '../src/database/setup';
import { redactPath } from '../src/common/request-logger.middleware';

describe('seed + logging helpers', () => {
  it('seeds six non-overlapping 30-minute slots across the next three IST days', () => {
    const now = new Date('2026-12-01T20:00:00Z'); // 1:30 AM on Dec 2 in IST
    const slots = seedSlotTimes(now);
    expect(slots).toHaveLength(6);
    const istDays = new Set(slots.map((s) => s.startsAt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })));
    expect([...istDays]).toEqual(['2026-12-03', '2026-12-04', '2026-12-05']);
    for (let i = 1; i < slots.length; i++) expect(+slots[i].startsAt).toBeGreaterThanOrEqual(+slots[i - 1].endsAt);
    expect(slots.every((s) => +s.endsAt - +s.startsAt === 30 * 60_000)).toBe(true);
  });

  it('redacts private tokens from logged paths', () => {
    expect(redactPath('/bookings/abcDEF123_secret-token/cancel')).toBe('/bookings/[redacted]/cancel');
    expect(redactPath('/slots')).toBe('/slots');
  });
});
