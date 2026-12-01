# ROVE Repair: booking a repair diagnosis

A small repair-booking experience. **NestJS + PostgreSQL** API and a **Next.js** frontend.
The frontend has two versions, so you can compare before and after:

| Route | What it is |
|---|---|
| `/` | **v2, the redesigned customer journey** (the submission) |
| `/b/<private-token>` | v2 private booking page: confirmation, saved state, cancel |
| `/legacy` | **v1, the original confusing form**, reproduced on purpose for comparison. Its problems are intentional. |

What was wrong with v1 and how v2 fixes it is in **[docs/UI-RESOLUTION.md](docs/UI-RESOLUTION.md)**. There's also a Word copy: `docs/ROVE-UI-Resolution.docx`.

---

## Quick start

Requirements: Node 20+ (tested on 22), Docker.

```bash
# 1. Database (Postgres 16 on 127.0.0.1:5455, plus an isolated rove_test DB for tests)
docker compose up -d

# 2. API
cd backend
cp .env.example .env          # then set LINK_SECRET to a random string (command is in the file)
npm ci
npm run setup                 # apply schema + seed 2 services and 6 appointments (first setup only)
npm run dev                   # http://127.0.0.1:4000

# 3. Web (new terminal)
cd frontend
cp .env.example .env
npm ci
npm run dev                   # http://localhost:3000  (proxies /api/* to the API)
```

| Command (in `backend/`) | Purpose |
|---|---|
| `npm run setup` | Apply the schema, then seed. Re-running it is safe and won't add duplicate slots. |
| `npm run db:reset` | Drop everything and reseed six fresh appointments over the **next** three days |
| `npm test` | Automated tests against a real Postgres (`rove_test` DB) |
| `npm run verify:live` | With the API running: fire real simultaneous and retried requests, check the DB, then clean up |

### How to check it's working

**Backend**
1. `curl http://127.0.0.1:4000/health` → `{"ok":true}`
2. `curl http://127.0.0.1:4000/slots` → six appointments with `"available": true`
3. `npm test` → `Tests: 10 passed`
4. `npm run verify:live` (API running) → `RESULT: ALL CHECKS PASSED`

**Frontend** (open http://localhost:3000; use DevTools → device toolbar at 375 px for phone width)
1. `/`: press **Confirm booking** with nothing filled in. An error summary appears with links to each field.
2. Choose a service and a time, then enter a name and email. Press **Confirm booking**, and you land on `/b/<token>` showing **Confirmed**.
3. Reload that page. The booking is still there (it comes from the database).
4. Press **Cancel this booking**, then **Yes, cancel it**. The page shows **Cancelled**. Back on `/`, the time is open again.
5. Conflict: fill in the form, then book the same time in a second tab. Press Confirm in the first tab. You get "just booked by someone else", your details are kept, and nearby times are offered.
6. `/legacy`: the old form, for comparison.

The full evidence for the race and retry checks is in **[docs/VERIFICATION.md](docs/VERIFICATION.md)**.

Seeded appointments are relative to "today". If you come back to the demo later and every time is in the past, run `npm run db:reset`.

---

## Assumptions

- **"Next three days" means the next three shop days after today** (in IST), with two 30-minute appointments per day: 6 in total. Seeding happens only when the `slots` table is empty, which is what "on first setup" means.
- **Shop timezone is Asia/Kolkata.** Timestamps are stored as `timestamptz` and always shown with an "IST" label. If the visitor's device is in another timezone, the time picker also shows the time in their local zone.
- **Availability does not depend on the service.** There's one technician, and both services take 30 minutes.
- **Prices are fixed diagnostic fees paid at the shop.** The UI says clearly that this is not the repair price.
- **Email is collected but not sent** (out of scope). The private link shown on screen is how the customer finds the booking again.
- **A client that sends extra fields (e.g. `pricePaise`) gets a 400**, not a silently-ignored value. I'd rather fail loudly than appear to accept a price.
- **Cancellation is allowed until the appointment's start time.** There's no fee, and it takes effect immediately.

## Three key product/design decisions

1. **Show the price and real times before asking who you are.** The order is Service → Time → Details. Prices, duration and "what's included" sit on the service cards. Booked times stay visible but crossed out, so the customer can see the schedule is real. Name and email come last and are the only two fields.
2. **The confirmation page is the source of truth.** After booking, the customer lands on `/b/<token>`. It shows a big status (Confirmed / Cancelled), date and time in IST, a reference code, "What happens next", **Add to calendar** and **Copy private link**. Reloading or reopening the link shows the saved state from the database. Cancelling happens on the same page, with an inline confirm step.
3. **Recovery keeps everything the customer typed.** If someone else takes the slot first, the details stay filled in. The conflict message sits next to the time picker and offers the three nearest open times as one-click buttons, and focus moves to "Confirm booking". If the network fails, "Try again" reuses the same idempotency key, so the retry can't double-book.

**The small interaction that reduces effort/uncertainty:** the **live appointment ticket** in the sidebar (below the form on phones) fills in as you choose. It always says what you'll pay, when, and that nothing is charged now. Two more touches help: a "Soonest" tag on the earliest open time, and the local-time hint for visitors outside IST. Motion is limited to one confirmation "pop", which is disabled under `prefers-reduced-motion`.

## Architecture

```
frontend (Next.js 16, App Router)            backend (NestJS 11)                    PostgreSQL 16
 /            BookingFlow (client)    ─┐      GET  /services                          services
 /b/[token]   BookingView (client)     ├─/api→ GET  /slots          (no customer data)  slots   (EXCLUDE overlap)
 /legacy      v1 form (client)        ─┘      POST /bookings       (Idempotency-Key)   bookings
                                              GET  /bookings/:token
                                              POST /bookings/:token/cancel
```

- **Same-origin proxy:** Next.js rewrites `/api/*` to the API, so there's no CORS setup and the API binds only to `127.0.0.1`.
- **Raw SQL via `pg`**, not an ORM. The booking guarantees live in database constraints, and the SQL that enforces them is short enough to read in one sitting (`backend/src/bookings/bookings.service.ts`, `backend/db/schema.sql`).

### Data model

- `services(id slug, name, summary, includes[], price_paise, duration_minutes)`: money is stored as integer paise.
- `slots(id uuid, starts_at timestamptz UNIQUE, ends_at)`, with `EXCLUDE USING gist (tstzrange(starts_at, ends_at) WITH &&)`. The database refuses overlapping appointments for the single technician.
- `bookings(id uuid, reference, slot_id, service_id, customer_name, customer_email, price_paise, duration_minutes, status, token_nonce, token_hash UNIQUE, idempotency_key UNIQUE, request_fingerprint, created_at, cancelled_at)`.
  Price and duration are **copied from `services` inside the INSERT** (`INSERT … SELECT sv.price_paise …`), so the request body never sets them.

### Concurrency control: exactly one winner per slot

```sql
CREATE UNIQUE INDEX bookings_one_confirmed_per_slot ON bookings (slot_id) WHERE status = 'confirmed';
```

Two simultaneous INSERTs for the same slot both reach the index, and Postgres lets exactly one commit. The loser gets `23505`, which the API turns into `409 SLOT_TAKEN` with up to three nearby open alternatives. There are no application-level locks and no check-then-insert race. The pre-checks only produce friendlier error messages; correctness does not depend on them. Because the index is *partial*, cancelling (`status='cancelled'`) releases the slot right away.

### Retry semantics (idempotency)

- `POST /bookings` **requires** an `Idempotency-Key` header (UUID). The frontend creates one key **per distinct request body** (service + slot + name + email) and reuses it for double-clicks, network retries and "Try again".
- The same key with the same body returns the **original** booking and the same private link: `200` with `replayed: true` instead of `201`. This also holds when the duplicates arrive in parallel: the unique index on `idempotency_key` catches the race, and the API re-reads the winner.
- The same key with a different body returns `422 IDEMPOTENCY_KEY_REUSED`, so a reused key can never return someone else's booking.
- If the attempt failed (e.g. slot taken), nothing is stored. Retrying the same key gives the same 409, which is the correct answer.
- Cancel is idempotent by nature: cancelling twice returns the cancelled booking.

### Private-link access

- `token = HMAC-SHA256(LINK_SECRET, bookingId + "." + randomNonce)`, encoded as base64url (43 chars, 256 bits).
- Only `sha256(token)` is stored. A database dump alone does not reveal working links. Because the token is derived, an idempotent replay can return the same link without storing it.
- Internal UUIDs and the human reference (`RV-XXX-XXX`) **grant nothing**. All wrong or unknown tokens get the same 404, so the API gives no hint about which tokens exist.
- Booking pages send `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex` and `Cache-Control: no-store`. The access log redacts tokens (`/bookings/[redacted]`), and request bodies are never logged. The email is shown masked (`a••••@example.test`) even to the link holder.
- **Limitation:** whoever has the link can view and cancel. There is no second factor. Forwarding the link forwards that power, and the UI says so. Rotating `LINK_SECRET` invalidates every existing link. With more time I'd add expiring magic links sent by email, or "confirm your email to cancel".

### Error handling

Every error has the shape `{ error: { code, message, field?, fields?, alternatives? } }`. Validation errors map to individual fields, and the UI connects them with `aria-describedby`. An unexpected error becomes a generic `500 SERVER_ERROR` whose message says nothing was booked. Only the error class and message are logged, never SQL parameters or customer data.

## Testing and verification

`cd backend && npm test`: **10 tests, all passing**, against a real Postgres (`rove_test` database, reset per run).

| Test | What it proves |
|---|---|
| 10 customers race for the same slot | exactly **1×201, 9×409 SLOT_TAKEN**, alternatives exclude the lost slot, DB holds 1 confirmed row |
| Same Idempotency-Key ×3 in parallel, then a later retry | **1 row**, one 201 and three 200s, identical token and reference |
| Same key, different body | 422, no data leak |
| Book, cancel, cancel again, re-read, rebook | the slot is released, cancel is idempotent, state persists |
| Client sends `pricePaise: 1` | 400. A real booking stores ₹499 from the server |
| Past slot | 409 SLOT_IN_PAST |
| UUID / reference / tampered token used as link | 404 for both GET and cancel; raw token not stored; `/slots` contains no customer data |
| Missing key, bad fields | field-level 400s |
| Seed helper | 6 non-overlapping 30-min slots on the next 3 IST days |
| Log redaction | tokens are stripped from logged paths |

**Manual checks (done in a browser at 375 px phone width and on desktop):** validation summary with links to each field. The conflict path: the form was filled, a second customer booked the same slot through the API, then Submit was pressed. The result was a 409 banner, the details were still filled in, and picking an alternative completed the booking. After that: confirmation, reload (state persisted), cancel with inline confirm, cancelled state. Also checked the legacy form renders.
**Not yet verified manually:** a full screen-reader pass (VoiceOver/NVDA) and Safari/iOS.

## Effort analysis and measurement

**Three sources of effort in the original process**

1. **Customer re-entry.** Contact details came before availability, so a customer who found no suitable time had already typed four fields for nothing. A lost slot meant starting over.
2. **Staff answering "am I booked?".** The vague "request submitted" message and the missing reference produced calls and emails asking for confirmation.
3. **Staff untangling double-promised slots and manual cancellations.** Calling the losing customer, rescheduling, and freeing slots by hand.

**Implemented in the core journey:** #1 and #3. Availability comes first, a conflict keeps all input and offers one-click alternatives, and the database guarantees one booking per slot. Self-serve cancellation releases the slot instantly. #2 is covered by the confirmation page and private link.

**Proposed lightweight automation (not built):** a scheduled job, run every 15 minutes, that sends each customer a reminder 24 hours before their appointment with the private link. The link would offer "Keep" or "Cancel". A cancellation releases the slot automatically, so staff never touch it, and fewer no-shows are expected.

**Measuring the improvement**

| Metric | v1 (old) | v2 (new) | Source |
|---|---|---|---|
| Form controls shown before you see any availability | 4 required text/select fields | 0 (service cards, then times) | **observed count** |
| Text fields typed per booking | 3 required (+2 optional) | 2 | **observed count** |
| Re-typed fields after losing a slot | all of them (and the customer is never told) | 0 | **observed** in manual test |
| Confirmation shows date, time, status, reference | no | yes | observed |
| "Is my booking confirmed?" contacts per 100 bookings | n/a | **hypothesis:** large reduction | measure via support tagging |
| Double-booked slots | possible | 0 (DB-enforced; 10-way race test) | **automated test** |
| Median time to book | n/a | **hypothesis:** under 60 s | measure with client timing events |

In production I'd log funnel events (step reached, conflict shown, alternative chosen, booking created) without personal data, and track the conflict-recovery rate: the share of 409s that end in a booking within 2 minutes.

## Limitations

- The private link is a bearer credential. See above.
- No rate limiting on `POST /bookings`. I'd add a per-IP throttle before going live.
- Slots are seeded, not generated. No calendar integration, no opening-hours model.
- Times always display in IST, with a local-time hint. The `.ics` file carries UTC, so calendars convert it correctly.
- Only the backend has automated tests. The frontend was verified manually.

## Proposed improvements

Playwright end-to-end tests for the phone happy path and the conflict path. Reminder automation (above). Email delivery with a magic link. Per-IP throttling. An admin view of the day's schedule. Rescheduling (moving a booking to another time) in one step.

## Assistance used

This project was built with AI assistance (Claude, via Claude Code), which wrote most of the code and documentation. _[Author: describe here what you reviewed, changed and decided yourself.]_ Libraries: NestJS, class-validator, node-postgres, Next.js, React. Fonts come from Google Fonts via `next/font`.
