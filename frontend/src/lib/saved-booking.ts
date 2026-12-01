/** Remembers the last booking link on this device so a returning customer doesn't have to find it again. */
const KEY = 'rove:lastBooking';
export interface SavedBooking { token: string; reference: string; startsAt: string; serviceName: string; status: 'confirmed' | 'cancelled' }

export function loadSaved(): SavedBooking | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as SavedBooking) : null;
  } catch {
    return null;
  }
}
export function saveBooking(b: SavedBooking) {
  try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* private mode: non-essential */ }
}
export function forgetBooking() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
