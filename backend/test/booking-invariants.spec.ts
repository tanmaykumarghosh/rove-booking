import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { Pool } from 'pg';
import { bookingBody, createTestApp, firstSlotId, key, resetBookings } from './helpers';

describe('Booking invariants (real PostgreSQL)', () => {
  let app: INestApplication;
  let pool: Pool;
  let slotId: string;
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, pool } = await createTestApp());
  });
  beforeEach(async () => {
    await resetBookings(pool);
    slotId = await firstSlotId(pool);
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('when 10 customers race for the same final slot, exactly one succeeds and the rest get SLOT_TAKEN with alternatives', async () => {
    const attempts = Array.from({ length: 10 }, (_, i) =>
      api().post('/bookings').set('Idempotency-Key', key()).send(bookingBody(slotId, { name: `Customer ${i}`, email: `c${i}@example.test` })),
    );
    const results = await Promise.all(attempts);
    const statuses = results.map((r) => r.status).sort();

    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(9);
    for (const loser of results.filter((r) => r.status === 409)) {
      expect(loser.body.error.code).toBe('SLOT_TAKEN');
      expect(loser.body.error.alternatives.length).toBeGreaterThan(0);
      expect(loser.body.error.alternatives.map((a: any) => a.id)).not.toContain(slotId);
    }
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM bookings WHERE slot_id = $1 AND status = 'confirmed'`, [slotId]);
    expect(rows[0].n).toBe(1);
  });

  it('a double-clicked / retried submission with the same Idempotency-Key creates one booking and returns the same link', async () => {
    const k = key();
    const send = () => api().post('/bookings').set('Idempotency-Key', k).send(bookingBody(slotId));
    const [a, b, c] = await Promise.all([send(), send(), send()]); // simultaneous double/triple click
    const later = await send(); // retry after a "network failure"

    const all = [a, b, c, later];
    expect(all.filter((r) => r.status === 201)).toHaveLength(1);
    expect(all.filter((r) => r.status === 200)).toHaveLength(3);
    expect(new Set(all.map((r) => r.body.token)).size).toBe(1);
    expect(new Set(all.map((r) => r.body.booking.reference)).size).toBe(1);
    expect(later.body.replayed).toBe(true);

    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM bookings`);
    expect(rows[0].n).toBe(1);
  });

  it('reusing an Idempotency-Key for a different booking is rejected instead of returning someone else’s booking', async () => {
    const k = key();
    await api().post('/bookings').set('Idempotency-Key', k).send(bookingBody(slotId)).expect(201);
    const res = await api().post('/bookings').set('Idempotency-Key', k).send(bookingBody(slotId, { email: 'other@example.test' }));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('cancelling releases the slot for another customer; cancelling twice is harmless', async () => {
    const first = await api().post('/bookings').set('Idempotency-Key', key()).send(bookingBody(slotId)).expect(201);
    const token = first.body.token;

    const slotsBefore = await api().get('/slots').expect(200);
    expect(slotsBefore.body.slots.find((s: any) => s.id === slotId).available).toBe(false);

    const cancelled = await api().post(`/bookings/${token}/cancel`).expect(200);
    expect(cancelled.body.booking.status).toBe('cancelled');
    expect(cancelled.body.booking.cancellable).toBe(false);
    await api().post(`/bookings/${token}/cancel`).expect(200); // idempotent

    const reread = await api().get(`/bookings/${token}`).expect(200); // persisted state
    expect(reread.body.booking.status).toBe('cancelled');

    const slotsAfter = await api().get('/slots').expect(200);
    expect(slotsAfter.body.slots.find((s: any) => s.id === slotId).available).toBe(true);

    await api().post('/bookings').set('Idempotency-Key', key()).send(bookingBody(slotId, { email: 'next@example.test' })).expect(201);
  });

  it('the server decides price: a client-sent price is rejected and the stored price comes from the service', async () => {
    const tampered = await api().post('/bookings').set('Idempotency-Key', key()).send(bookingBody(slotId, { pricePaise: 1 }));
    expect(tampered.status).toBe(400);
    expect(tampered.body.error.fields.pricePaise).toBeDefined();

    const ok = await api().post('/bookings').set('Idempotency-Key', key()).send(bookingBody(slotId, { serviceId: 'laptop-diagnosis' })).expect(201);
    expect(ok.body.booking.service.pricePaise).toBe(49900);
    expect(ok.body.booking.service.durationMinutes).toBe(30);
  });

  it('a past appointment cannot be booked', async () => {
    const { rows } = await pool.query(
      `INSERT INTO slots (starts_at, ends_at) VALUES (now() - interval '2 days', now() - interval '2 days' + interval '30 minutes') RETURNING id`,
    );
    const res = await api().post('/bookings').set('Idempotency-Key', key()).send(bookingBody(rows[0].id));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLOT_IN_PAST');
    await pool.query(`DELETE FROM slots WHERE id = $1`, [rows[0].id]);
  });

  it('only the private token grants access: internal IDs, references and wrong tokens all get the same 404', async () => {
    const res = await api().post('/bookings').set('Idempotency-Key', key()).send(bookingBody(slotId)).expect(201);
    const { rows } = await pool.query(`SELECT id, token_hash FROM bookings`);
    expect(res.body.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(rows[0].token_hash).not.toBe(res.body.token); // raw token is never stored

    for (const guess of [rows[0].id, res.body.booking.reference, res.body.token.slice(0, -1) + 'x']) {
      const r = await api().get(`/bookings/${guess}`);
      expect(r.status).toBe(404);
      expect(r.body.error.code).toBe('BOOKING_NOT_FOUND');
      await api().post(`/bookings/${guess}/cancel`).expect(404);
    }
    const view = await api().get(`/bookings/${res.body.token}`).expect(200);
    expect(view.body.booking.customer.emailMasked).not.toContain('asha@');
    expect(JSON.stringify(await api().get('/slots').then((r) => r.body))).not.toContain('asha');
  });

  it('missing Idempotency-Key and invalid fields return field-level errors', async () => {
    const noKey = await api().post('/bookings').send(bookingBody(slotId));
    expect(noKey.status).toBe(400);
    expect(noKey.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    const bad = await api().post('/bookings').set('Idempotency-Key', key()).send(bookingBody(slotId, { name: ' ', email: 'nope' }));
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.fields).sort()).toEqual(['email', 'name']);
  });
});
