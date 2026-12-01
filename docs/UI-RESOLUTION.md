# ROVE Repair: UI problems in v1 and how v2 fixes them

**v1 (old):** `/legacy`, a reproduction of the original customer-facing form.
**v2 (new):** `/`, then `/b/<private-token>`.

The brief named four failures: unexplained service names, contact details asked before availability, vague confirmation, and two people promised the final slot. v1 reproduces those and a few related problems. Each row below gives the problem as a customer sees it, why it costs effort or trust, and what v2 does instead.

## Summary

| # | Problem in v1 (old) | Impact | Resolution in v2 (new) | Where |
|---|---|---|---|---|
| 1 | Services are codes (`SVC-PH-DX`, `SVC-LT-DX`), with no price, duration or description | The customer can't tell what they're buying or what it costs | Service cards show name, **₹299 / ₹499**, **30 min**, a plain-language "for devices that…" summary and what's included | `BookingFlow.tsx` step 1 |
| 2 | Nothing says the fee is for diagnosis only | Fear of a surprise bill, or confusion with the repair price | A dashed note: *"The price is the diagnosis fee, not the repair… written quote… no obligation… pay at the shop."* It is repeated on the ticket and the confirmation | step 1, ticket |
| 3 | Name, email, mobile and address are required **before** any time is shown | Wasted typing if no time suits, and the main reason people abandon the form | Order is **Service → Time → Details**. Only **name + email** are asked, at the end | `BookingFlow.tsx` |
| 4 | Phone, address and comments are collected and then thrown away | Effort for no benefit, and unnecessary personal data | Those fields are removed | step 3 |
| 5 | The slot list shows raw UTC timestamps (`2026-12-02T05:00:00.000Z`) | The customer can't read the time, and timezone mistakes cause no-shows | Times are grouped by day ("Tomorrow · 2 Dec"), shown as **"10:30 am"**, labelled **IST**, with a local-time hint for visitors outside IST | step 2 |
| 6 | Booked times are hidden or indistinguishable | The customer picks a time that's already gone | Booked times stay visible but crossed out and marked "Booked". Each day shows "2 open" or "Full", and the earliest open time is tagged "Soonest" | step 2 |
| 7 | **Confirmation says "request submitted… we will get back to you" even when the booking failed** | Two people believe they hold the last slot, and staff get the angry calls | The database allows only one confirmed booking per slot. The loser sees **"That time was just booked by someone else"** with three nearby times as one-click buttons. Their details stay filled in | `bookings.service.ts`, conflict banner |
| 8 | No reference, no status, no date in the confirmation | "Am I booked?" calls and emails | A private page with a large **Confirmed** status, date and time in IST, reference `RV-XXX-XXX`, and a 3-step "What happens next" | `BookingView.tsx` |
| 9 | No way to see the booking again | The customer has to call the shop | A **private link** that survives reload and can be reopened, plus **Copy private link** and **Add to calendar** (.ics). The home page also reminds returning visitors on the same device | `/b/[token]`, `saved-booking.ts` |
| 10 | No way to cancel | No-shows, and staff free slots by hand | **Cancel this booking** with an inline confirm that names the date and time. Cancellation is instant and free, the slot is released immediately, and a clear Cancelled state is shown | `BookingView.tsx` |
| 11 | Every Submit click sends a new request, and errors are swallowed | Duplicate bookings, or silent failure | The button shows a busy state ("Booking your time…"). An **Idempotency-Key** is reused on retry, so a double-click or "Try again" can never create two bookings | `BookingFlow.tsx`, API |
| 12 | Only error: *"Error: Please fill all required fields."* | The customer doesn't know which field is wrong | An error summary with links to each field, an inline message per field with `aria-invalid` and `aria-describedby`, and focus moved to the summary | step 3 |
| 13 | No loading, empty or server-error states | A blank dropdown looks broken | Skeletons while loading. "No open times" empty state with Check again. Load errors offer Try again. Network failures say "your details are still here" | throughout |
| 14 | Low-contrast grey labels, 13 px text, no focus styles, labels not tied to inputs | Hard to read; hard to use by keyboard or screen reader | AA-contrast palette, 16 px base text, a visible 3 px focus ring, real `<label>`s, `fieldset`/`legend` per step, radios fully keyboard-operable, `prefers-reduced-motion` respected | `globals.css` |
| 15 | Fixed-width desktop layout | Cramped on phones | Responsive: one column on phones; on desktop the summary ticket stays in view beside the form | `globals.css` |
| 16 | Fine print: *"Management reserves the right to reschedule"* | Undermines trust | Replaced by plain promises: *Free cancellation online · No payment now · No account needed* | ticket |

## Server-side guarantees behind the UI

The UI fixes depend on these API rules:

- **The server decides price, duration and availability.** The request body accepts only `serviceId`, `slotId`, `name` and `email`. An extra field such as `pricePaise` is rejected with a 400.
- **Exactly one winner per slot.** A partial unique index allows only one `confirmed` booking per slot. A 10-way concurrent test produces 1 success and 9 × `409 SLOT_TAKEN`.
- **Retry-safe.** The same `Idempotency-Key` with the same body returns the same booking and link (`200`, `replayed: true`). The same key with a different body returns 422.
- **Private link.** The token is an HMAC of the booking ID and a random nonce, with only its hash stored. The internal ID and the reference code grant no access.
- **Persistence.** Bookings and cancellations live in PostgreSQL and survive restarts.

## Before and after: customer journey

**v1:**
1. Type name, email, mobile and address.
2. Pick a service code.
3. Pick a raw UTC timestamp.
4. Submit.
5. See "We will get back to you".
6. Don't know whether you're booked. No reference, no way to cancel.

**v2:**
1. Tap a service (price visible).
2. Tap an open time (IST).
3. Type name and email.
4. Tap **Confirm booking**.
5. Land on the private **Confirmed** page with reference, next steps, calendar and link.
6. Reopen or cancel at any time.

## Observed counts (not estimates)

- Inputs before any availability is shown: **v1: 4 required · v2: 0**
- Text fields typed: **v1: 3 required + 2 optional · v2: 2**
- Fields re-typed after a slot conflict: **v1: all, and the failure is never reported · v2: 0**

Time savings and fewer support contacts are **hypotheses** to measure with funnel events and support-ticket tagging. They have not been measured.
