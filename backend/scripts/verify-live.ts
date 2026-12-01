/**
 * Live verification against a RUNNING API (npm run dev), not the test harness.
 *   npm run verify:live
 *
 * 1. Two customers submit the same slot at the same instant      -> expect one 201, one 409 SLOT_TAKEN
 * 2. One customer double-clicks, then retries after a "timeout" -> expect one booking, same link every time
 * Then it cancels what it booked, so the demo data is left as it was.
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { Pool } from 'pg';

const API = process.env.API_URL ?? `http://127.0.0.1:${process.env.PORT ?? 4000}`;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function post(path: string, body: unknown, key?: string) {
  const t = Date.now();
  const res = await fetch(API + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, ms: Date.now() - t, body: (await res.json()) as any };
}
const confirmedFor = async (slotId: string) =>
  (await pool.query(`SELECT count(*)::int AS n FROM bookings WHERE slot_id = $1 AND status = 'confirmed'`, [slotId])).rows[0].n;
const short = (t: string) => `${t.slice(0, 6)}…`;
let failed = false;
const check = (ok: boolean, label: string) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`);
  if (!ok) failed = true;
};

(async () => {
  const { slots } = (await (await fetch(`${API}/slots`)).json()) as any;
  const open = slots.filter((s: any) => s.available);
  if (open.length < 2) throw new Error('Need at least 2 open slots. Run `npm run db:reset` first.');
  const tokens: string[] = [];

  // ---------- 1. Two simultaneous requests for one slot ----------
  const raceSlot = open[0].id;
  console.log(`\n[1] Two customers submit slot ${raceSlot.slice(0, 8)} at the same time (different Idempotency-Keys)`);
  const [a, b] = await Promise.all([
    post('/bookings', { serviceId: 'phone-diagnosis', slotId: raceSlot, name: 'Customer A', email: 'a@example.test' }, randomUUID()),
    post('/bookings', { serviceId: 'laptop-diagnosis', slotId: raceSlot, name: 'Customer B', email: 'b@example.test' }, randomUUID()),
  ]);
  for (const [who, r] of [['A', a], ['B', b]] as const) {
    console.log(`  Customer ${who}: HTTP ${r.status} ${r.body.error?.code ?? r.body.booking?.reference} (${r.ms} ms)` +
      (r.body.error?.alternatives ? `  alternatives offered: ${r.body.error.alternatives.length}` : ''));
    if (r.body.token) tokens.push(r.body.token);
  }
  const statuses = [a.status, b.status].sort();
  check(statuses[0] === 201 && statuses[1] === 409, 'exactly one 201 and one 409');
  check([a, b].some((r) => r.body.error?.code === 'SLOT_TAKEN'), 'loser receives SLOT_TAKEN with a recovery path');
  const n1 = await confirmedFor(raceSlot);
  console.log(`  DB: confirmed bookings for this slot = ${n1}`);
  check(n1 === 1, 'database holds exactly one confirmed booking');

  // ---------- 2. Retried / double-clicked submission ----------
  const retrySlot = open[1].id;
  const key = randomUUID();
  const body = { serviceId: 'phone-diagnosis', slotId: retrySlot, name: 'Customer C', email: 'c@example.test' };
  console.log(`\n[2] Customer C double-clicks (2 parallel requests), then retries once more, all with key ${key.slice(0, 8)}…`);
  const [c1, c2] = await Promise.all([post('/bookings', body, key), post('/bookings', body, key)]);
  const c3 = await post('/bookings', body, key);
  for (const [label, r] of [['click 1', c1], ['click 2', c2], ['retry  ', c3]] as const) {
    console.log(`  ${label}: HTTP ${r.status} ref=${r.body.booking?.reference} replayed=${r.body.replayed} link=${short(r.body.token)}`);
  }
  tokens.push(c1.body.token);
  check([c1, c2, c3].filter((r) => r.status === 201).length === 1, 'exactly one 201 (created)');
  check([c1, c2, c3].filter((r) => r.status === 200 && r.body.replayed).length === 2, 'the other two are 200 replayed=true');
  check(new Set([c1, c2, c3].map((r) => r.body.token)).size === 1, 'all three return the same private link');
  const n2 = (await pool.query(`SELECT count(*)::int AS n FROM bookings WHERE idempotency_key = $1`, [key])).rows[0].n;
  console.log(`  DB: rows with this Idempotency-Key = ${n2}`);
  check(n2 === 1, 'database holds exactly one booking');

  const misuse = await post('/bookings', { ...body, email: 'someone-else@example.test' }, key);
  console.log(`  same key, different email: HTTP ${misuse.status} ${misuse.body.error?.code}`);
  check(misuse.status === 422, 'reusing a key for different details is refused');

  // ---------- cleanup ----------
  for (const t of tokens) await post(`/bookings/${t}/cancel`, {});
  console.log(`\nCleanup: cancelled ${tokens.length} booking(s); slots released.`);
  console.log(failed ? '\nRESULT: FAILED' : '\nRESULT: ALL CHECKS PASSED');
  await pool.end();
  process.exit(failed ? 1 : 0);
})().catch(async (e) => {
  console.error('verify-live error:', e.message, `(is the API running at ${API}?)`);
  await pool.end();
  process.exit(1);
});
