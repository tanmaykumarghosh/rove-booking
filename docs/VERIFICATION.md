# Verification note: simultaneous bookings and retried submissions

This note shows how two behaviours were tested:

- **Two simultaneous requests for one slot:** exactly one may succeed.
- **A retried or double-clicked submission:** it must not create a duplicate booking.

Every check is labelled with how it was done:

| Label | Meaning |
|---|---|
| **AUTOMATED** | A Jest test against a real PostgreSQL database. It runs with `npm test` and needs no human. |
| **SCRIPTED (live)** | A script that fires real HTTP requests at the running API and checks the database. It runs with `npm run verify:live`. |
| **MANUAL** | A person, or a person-driven browser, using the UI. Not repeatable by a command. |

Environment: Node 22, PostgreSQL 16 (Docker), NestJS 11, Next.js 16, Linux. Runs recorded on 2026-12-01.

---

## Why it should work (the mechanism being tested)

**One slot, one winner.** The rule lives in the database:

```sql
CREATE UNIQUE INDEX bookings_one_confirmed_per_slot ON bookings (slot_id) WHERE status = 'confirmed';
```

When two INSERTs race, PostgreSQL commits one. The other fails with `unique_violation`, and the API maps that failure to `409 SLOT_TAKEN` with up to three nearby open times. No application lock or check-then-insert step is involved, so timing cannot break the rule.

**Retry safety.** The client sends an `Idempotency-Key` (UUID) with each booking request. There is one key per set of booking details, and it is reused for double-clicks and "Try again".

- `bookings.idempotency_key` is `UNIQUE`.
- A second request with the same key and the same details gets the original booking back: `200`, `replayed: true`, and the same private link.
- The same key with different details gets `422 IDEMPOTENCY_KEY_REUSED`.
- If the duplicates arrive in parallel, the unique index catches the race, and the API re-reads the winning row.

---

## 1. AUTOMATED: Jest tests against real PostgreSQL

Command: `cd backend && npm test`. The tests use a separate `rove_test` database that is reset on each run.
Code: [`backend/test/booking-invariants.spec.ts`](../backend/test/booking-invariants.spec.ts)

| Test | What it does | Asserts |
|---|---|---|
| 10-way race | Sends **10 concurrent** `POST /bookings` for the same slot, each with its own key | exactly **1 × 201** and **9 × 409 `SLOT_TAKEN`**. Every 409 includes alternatives, none of which is the lost slot. The DB has **1** confirmed row for the slot |
| Double-click + retry | Sends **3 concurrent** requests with the **same key**, then a 4th afterwards | **1 × 201, 3 × 200** (`replayed: true`). All four return the **same token and reference**. The DB has **1** row in total |
| Key reuse | Same key, different email | `422 IDEMPOTENCY_KEY_REUSED`. No booking data is returned |
| Release after cancel | Book, cancel, cancel again, re-read, book again | The slot shows unavailable while booked and available after cancel. The second cancel is a harmless 200, and a new customer can book the slot |

Output recorded on 2026-12-01:

```
✓ when 10 customers race for the same final slot, exactly one succeeds and the rest get SLOT_TAKEN with alternatives (166 ms)
✓ a double-clicked / retried submission with the same Idempotency-Key creates one booking and returns the same link (25 ms)
✓ reusing an Idempotency-Key for a different booking is rejected instead of returning someone else’s booking (31 ms)
✓ cancelling releases the slot for another customer; cancelling twice is harmless (50 ms)
✓ the server decides price: a client-sent price is rejected and the stored price comes from the service (14 ms)
✓ a past appointment cannot be booked (13 ms)
✓ only the private token grants access: internal IDs, references and wrong tokens all get the same 404 (35 ms)
✓ missing Idempotency-Key and invalid fields return field-level errors (9 ms)
✓ seeds six non-overlapping 30-minute slots across the next three IST days (3 ms)
✓ redacts private tokens from logged paths (1 ms)
Tests: 10 passed, 10 total
```

---

## 2. SCRIPTED (live): real HTTP requests against the running API

Command (with the API running via `npm run dev`): `cd backend && npm run verify:live`
Code: [`backend/scripts/verify-live.ts`](../backend/scripts/verify-live.ts)

This check goes through the real HTTP server, the real validation pipeline and the real demo database. It is not the test harness. The script cancels everything it booked when it finishes. The cancelled rows remain as history, so run `npm run db:reset` before a demo recording.

Output recorded on 2026-12-01:

```
[1] Two customers submit slot 9cb0304d at the same time (different Idempotency-Keys)
  Customer A: HTTP 201 RV-NXP-PV8 (19 ms)
  Customer B: HTTP 409 SLOT_TAKEN (35 ms)  alternatives offered: 3
  PASS  exactly one 201 and one 409
  PASS  loser receives SLOT_TAKEN with a recovery path
  DB: confirmed bookings for this slot = 1
  PASS  database holds exactly one confirmed booking

[2] Customer C double-clicks (2 parallel requests), then retries once more, all with key 25563a2e…
  click 1: HTTP 201 ref=RV-TVC-X9F replayed=false link=C1tkWt…
  click 2: HTTP 200 ref=RV-TVC-X9F replayed=true link=C1tkWt…
  retry  : HTTP 200 ref=RV-TVC-X9F replayed=true link=C1tkWt…
  PASS  exactly one 201 (created)
  PASS  the other two are 200 replayed=true
  PASS  all three return the same private link
  DB: rows with this Idempotency-Key = 1
  PASS  database holds exactly one booking
  same key, different email: HTTP 422 IDEMPOTENCY_KEY_REUSED
  PASS  reusing a key for different details is refused

Cleanup: cancelled 2 booking(s); slots released.
RESULT: ALL CHECKS PASSED
```

The script was then run **5 more times in a row**: **5/5 ALL CHECKS PASSED**.

---

## 3. MANUAL: through the UI

These checks used the browser at 375 px (phone) width. During development they were performed with an AI-driven browser session.
_[Author: repeat these yourself before submitting, then replace this line with who did it and when.]_

**Slot conflict and recovery (phone width)**
1. Open `/`. Choose Phone diagnosis and the "Soonest" time. Type a name and email.
2. Before pressing Confirm, have a second customer take the same slot. This was done with a `curl POST /api/bookings`; a second browser tab works too.
3. Press **Confirm booking**.

**Observed:** a warning appeared beside the time picker: "That time was just booked by someone else". It offered three nearby times as buttons. Name and email were still filled in, and the lost time showed as crossed out and "Booked". Choosing an alternative and confirming opened the Confirmed page.

**Double-click protection in the UI**
While a request is in flight, the button shows "Booking your time…" and is disabled. "Try again" after an error sends the same Idempotency-Key, so even a click that gets past the disabled state is deduplicated by the server. That deduplication is the part covered by sections 1 and 2.

**Persistence**
Reloading `/b/<token>` showed the same booking. After cancelling, a reload showed **Cancelled**, and the slot was open again on `/`.

**Not yet verified:** a network failure mid-request in the UI (DevTools → Offline → Confirm → back online → Try again). The server side of this retry is covered by the automated and scripted checks above, but the UI path has not been exercised. Screen readers, Safari/iOS, and more than one server process are also untested. The design holds with several processes because the rule is in the database, but that was not run.

---

## How to reproduce everything

```bash
docker compose up -d
cd backend && npm ci && cp .env.example .env && npm run setup
npm test                      # AUTOMATED
npm run dev                   # in one terminal
npm run verify:live           # SCRIPTED, in another terminal
npm run db:reset              # fresh demo data afterwards
```
