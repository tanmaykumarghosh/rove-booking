export const SHOP_TZ = 'Asia/Kolkata';

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

const fmt = (opts: Intl.DateTimeFormatOptions, tz = SHOP_TZ) => new Intl.DateTimeFormat('en-IN', { timeZone: tz, ...opts });

/** "Wed, 2 Dec" */
export const dayLabel = (iso: string) => fmt({ weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));
/** "Wednesday 2 December" */
export const longDay = (iso: string) => fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso));
/** "10:30 am" */
export const timeLabel = (iso: string, tz = SHOP_TZ) =>
  fmt({ hour: 'numeric', minute: '2-digit', hour12: true }, tz).format(new Date(iso)).replace(/\s?([ap])\.?m\.?/i, ' $1m').toLowerCase();
export const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: SHOP_TZ });

/** "Today", "Tomorrow" or "" relative to the shop's calendar. */
export function relativeDay(iso: string): string {
  const diff = Math.round((Date.parse(dayKey(iso)) - Date.parse(dayKey(new Date().toISOString()))) / 86_400_000);
  return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : '';
}

export function browserTz(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    return null;
  }
}
/** True when the visitor's device is not on IST, so we should show their local time too. */
export function differsFromShop(tz: string | null) {
  if (!tz) return false;
  const probe = new Date();
  return fmt({ hour: 'numeric', minute: 'numeric', day: 'numeric' }, tz).format(probe) !== fmt({ hour: 'numeric', minute: 'numeric', day: 'numeric' }).format(probe);
}

/** Builds a minimal .ics so the appointment lands in the customer's own calendar. */
export function icsFor(opts: { reference: string; title: string; startsAt: string; endsAt: string; url: string }) {
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ROVE Repair//Booking//EN', 'BEGIN:VEVENT',
    `UID:${opts.reference}@rove-repair.example`, `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(opts.startsAt)}`, `DTEND:${stamp(opts.endsAt)}`,
    `SUMMARY:${opts.title} — ROVE Repair`,
    `DESCRIPTION:Booking ${opts.reference}. Manage or cancel: ${opts.url}`,
    'LOCATION:ROVE Repair Studio (fictional)', 'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.join('\r\n');
}
