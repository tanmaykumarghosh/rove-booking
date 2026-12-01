export interface Service {
  id: string;
  name: string;
  summary: string;
  includes: string[];
  pricePaise: number;
  durationMinutes: number;
  feeNote: string;
}
export interface Slot {
  id: string;
  startsAt: string;
  endsAt: string;
  available: boolean;
}
export interface Booking {
  reference: string;
  status: 'confirmed' | 'cancelled';
  cancellable: boolean;
  service: { id: string; name: string; pricePaise: number; durationMinutes: number };
  slot: { startsAt: string; endsAt: string };
  customer: { name: string; emailMasked: string };
  createdAt: string;
  cancelledAt: string | null;
}
export interface ApiErrorBody {
  code: string;
  message: string;
  field?: string;
  fields?: Record<string, string>;
  alternatives?: Omit<Slot, 'available'>[];
}

/** Thrown for any non-2xx. `network` is true when the server was never reached (safe to retry). */
export class ApiError extends Error {
  constructor(public status: number, public body: ApiErrorBody, public network = false) {
    super(body.message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, { code: 'NETWORK', message: 'We couldn’t reach the shop’s booking system. Check your connection and try again.' }, true);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.error ?? { code: 'SERVER_ERROR', message: 'Something went wrong on our side. Please try again.' },
      res.status >= 502, // proxy couldn't reach the API
    );
  }
  return data as T;
}

export const api = {
  services: () => call<{ services: Service[] }>('/services'),
  slots: () => call<{ timezone: string; slots: Slot[] }>('/slots'),
  createBooking: (body: { serviceId: string; slotId: string; name: string; email: string }, idempotencyKey: string) =>
    call<{ token: string; replayed: boolean; booking: Booking }>('/bookings', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  booking: (token: string) => call<{ booking: Booking }>(`/bookings/${encodeURIComponent(token)}`),
  cancel: (token: string) => call<{ booking: Booking }>(`/bookings/${encodeURIComponent(token)}/cancel`, { method: 'POST' }),
};
