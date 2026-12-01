'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api, ApiError, Booking } from '@/lib/api';
import { dayLabel, icsFor, longDay, relativeDay, rupees, timeLabel } from '@/lib/format';
import { forgetBooking, loadSaved, saveBooking } from '@/lib/saved-booking';
import * as I from './Icons';

type State =
  | { kind: 'loading' }
  | { kind: 'not-found'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; booking: Booking };

export function BookingView({ token, justBooked }: { token: string; justBooked: boolean }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [justCancelled, setJustCancelled] = useState(false);
  const [copied, setCopied] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    try {
      const { booking } = await api.booking(token);
      setState({ kind: 'ready', booking });
    } catch (e) {
      const ae = e as ApiError;
      setState(ae.status === 404 ? { kind: 'not-found', message: ae.message } : { kind: 'error', message: ae.message });
    }
  }, [token]);

  useEffect(() => {
    load();
    // Drop "?new=1" so a reload shows the plain saved booking rather than re-celebrating.
    if (justBooked) window.history.replaceState(null, '', `/b/${token}`);
  }, [load, justBooked, token]);

  useEffect(() => {
    if (state.kind === 'ready') headingRef.current?.focus();
  }, [state.kind, justCancelled]);

  useEffect(() => {
    if (confirmingCancel) keepRef.current?.focus();
  }, [confirmingCancel]);

  // Keep the "you have a booking" reminder on the home page in sync with reality.
  useEffect(() => {
    if (state.kind !== 'ready') return;
    const b = state.booking;
    const saved = loadSaved();
    if (b.status === 'cancelled' && saved?.token === token) forgetBooking();
    else if (b.status === 'confirmed') saveBooking({ token, reference: b.reference, startsAt: b.slot.startsAt, serviceName: b.service.name, status: b.status });
  }, [state, token]);

  async function cancel() {
    setCancelling(true);
    setCancelError(null);
    try {
      const { booking } = await api.cancel(token);
      setState({ kind: 'ready', booking });
      setConfirmingCancel(false);
      setJustCancelled(true);
    } catch (e) {
      const ae = e as ApiError;
      setCancelError(ae.body.code === 'BOOKING_STARTED' ? ae.message : `${ae.message} Your booking is unchanged.`);
    } finally {
      setCancelling(false);
    }
  }

  async function copyLink() {
    const url = `${window.location.origin}/b/${token}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt('Copy your private booking link:', url);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  function downloadIcs(b: Booking) {
    const ics = icsFor({ reference: b.reference, title: b.service.name, startsAt: b.slot.startsAt, endsAt: b.slot.endsAt, url: `${window.location.origin}/b/${token}` });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    a.download = `rove-${b.reference}.ics`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (state.kind === 'loading') {
    return (
      <div aria-busy="true">
        <p className="visually-hidden" role="status">Loading your booking…</p>
        <div className="skeleton" style={{ height: 28, width: 120, borderRadius: 999 }} />
        <div className="skeleton" style={{ height: 52, width: 'min(520px, 100%)', marginTop: 16 }} />
        <div className="skeleton" style={{ height: 220, marginTop: 28 }} />
      </div>
    );
  }

  if (state.kind === 'not-found' || state.kind === 'error') {
    const nf = state.kind === 'not-found';
    return (
      <div className="empty" style={{ maxWidth: 560, marginInline: 'auto', textAlign: 'left' }}>
        <h1 style={{ fontSize: '1.6rem', marginBottom: '0.5rem' }}>{nf ? 'We can’t find this booking' : 'Your booking didn’t load'}</h1>
        <p>{state.message}</p>
        {nf && <p>Booking links are long and private. If you copied the link from a message, make sure you copied all of it.</p>}
        <div className="actions-row">
          {!nf && <button className="btn btn--primary" onClick={load}><I.Refresh /> Try again</button>}
          <Link className={`btn ${nf ? 'btn--primary' : 'btn--secondary'}`} href="/">Book a new appointment</Link>
        </div>
      </div>
    );
  }

  const b = state.booking;
  const confirmed = b.status === 'confirmed';
  const rel = relativeDay(b.slot.startsAt);
  const when = `${rel ? rel + ', ' : ''}${longDay(b.slot.startsAt)}`;
  const time = `${timeLabel(b.slot.startsAt)} – ${timeLabel(b.slot.endsAt)} IST`;
  const isLaptop = b.service.id === 'laptop-diagnosis';

  return (
    <div className="booking-grid">
      <div className="section-gap">
        <div className="status-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem' }}>
            <span className={`check-badge ${confirmed ? '' : 'check-badge--muted'} ${justBooked || justCancelled ? 'pop' : ''}`} aria-hidden="true">
              {confirmed ? <I.Check size={26} /> : <I.X size={24} />}
            </span>
            <span className={`status-pill status-pill--${b.status}`}>{confirmed ? 'Confirmed' : 'Cancelled'}</span>
          </div>
          <h1 ref={headingRef} tabIndex={-1} style={{ outline: 'none' }}>
            {confirmed ? (justBooked ? 'You’re booked.' : 'Your booking is confirmed.') : 'This booking is cancelled.'}
          </h1>
          <p className="when">
            {confirmed ? <>{when}<br /><span>{time}</span></> : <><s>{when}, {timeLabel(b.slot.startsAt)}</s></>}
          </p>
          <p className="lede">
            {confirmed
              ? `The time is reserved for you, ${b.customer.name.split(' ')[0]}. You don’t need to call or wait for an email. This page is your confirmation.`
              : justCancelled
                ? 'Done. There’s no fee, and the time has been released so someone else can book it.'
                : `Cancelled${b.cancelledAt ? ` on ${dayLabel(b.cancelledAt)}` : ''}. No fee was charged.`}
          </p>
          <p className="visually-hidden" role="status">
            {justBooked && confirmed ? `Booking confirmed for ${when} at ${time}. Reference ${b.reference}.` : ''}
            {justCancelled ? 'Booking cancelled. No fee charged.' : ''}
          </p>
        </div>

        {confirmed ? (
          <section className="panel" aria-labelledby="next-h">
            <h2 id="next-h">What happens next</h2>
            <ol className="next-steps">
              <li><div><strong>Bring your {isLaptop ? 'laptop and its charger' : 'phone'}</strong><span>Arrive a few minutes early. Back up your data if you can.{isLaptop ? '' : ' Remove any screen lock or tell the technician your passcode.'}</span></div></li>
              <li><div><strong>30-minute diagnosis</strong><span>The technician finds the fault while you wait.</span></div></li>
              <li><div><strong>Get a written quote and decide</strong><span>Pay the {rupees(b.service.pricePaise)} diagnosis fee at the shop. The repair only goes ahead if you approve the quote.</span></div></li>
            </ol>
            <div className="actions-row">
              <button className="btn btn--primary" onClick={() => downloadIcs(b)}><I.Calendar /> Add to calendar</button>
              <button className="btn btn--secondary" onClick={copyLink} aria-live="polite">
                {copied ? <><I.Check /> Link copied</> : <><I.Link /> Copy private link</>}
              </button>
            </div>
            <p className="private-note"><I.Lock size={14} /> <span>Anyone with this link can see and cancel this booking, so only share it with people you trust. Bookmark it or add it to your calendar to find it again.</span></p>
          </section>
        ) : (
          <section className="panel">
            <h2>Need a different time?</h2>
            <p>Open times update instantly, including the one you just released.</p>
            <div className="actions-row"><Link className="btn btn--primary" href="/">Book a new appointment</Link></div>
          </section>
        )}

        {b.cancellable && (
          <section className="panel" aria-labelledby="cancel-h">
            <h2 id="cancel-h">Can&rsquo;t make it?</h2>
            <p>Cancelling is free and instant. It releases the time for someone else.</p>
            {!confirmingCancel ? (
              <div className="actions-row"><button className="btn btn--secondary" onClick={() => setConfirmingCancel(true)}>Cancel this booking</button></div>
            ) : (
              <div className="cancel-confirm" role="group" aria-labelledby="cancel-q">
                <p id="cancel-q"><strong>Cancel your {b.service.name.toLowerCase()} on {dayLabel(b.slot.startsAt)} at {timeLabel(b.slot.startsAt)}?</strong> You can&rsquo;t undo this, but you can book again if the time is still open.</p>
                {cancelError && <p className="field__error" role="alert"><I.Alert size={14} />{cancelError}</p>}
                <div className="actions-row">
                  <button className="btn btn--danger" onClick={cancel} disabled={cancelling}>
                    {cancelling ? <><span className="spinner" aria-hidden="true" /> Cancelling…</> : 'Yes, cancel it'}
                  </button>
                  <button ref={keepRef} className="btn btn--secondary" onClick={() => { setConfirmingCancel(false); setCancelError(null); }} disabled={cancelling}>Keep my booking</button>
                </div>
              </div>
            )}
          </section>
        )}
        {confirmed && !b.cancellable && (
          <p className="alert alert--info"><I.Info /> <span>This appointment has started, so it can&rsquo;t be cancelled online.</span></p>
        )}
      </div>

      <aside aria-label="Booking details">
        <div className="ticket">
          <div className="ticket__section">
            <p className="ticket__eyebrow">Booking reference</p>
            <p className="ref" style={{ fontSize: '1.5rem', marginTop: '0.25rem' }}>{b.reference}</p>
            <p className="ticket__small">Quote this at the counter or if you contact the shop.</p>
          </div>
          <div className="ticket__perf" aria-hidden="true" />
          <div className="ticket__section">
            <dl>
              <dt>Status</dt><dd>{confirmed ? 'Confirmed' : 'Cancelled'}</dd>
              <dt>Service</dt><dd>{b.service.name}</dd>
              <dt>Date</dt><dd>{dayLabel(b.slot.startsAt)}</dd>
              <dt>Time</dt><dd>{time}</dd>
              <dt>Name</dt><dd>{b.customer.name}</dd>
              <dt>Email</dt><dd>{b.customer.emailMasked}</dd>
              <dt>Where</dt><dd>ROVE Repair Studio<br /><span style={{ fontWeight: 400, color: 'var(--ink-2)' }}>fictional address</span></dd>
            </dl>
          </div>
          <div className="ticket__perf" aria-hidden="true" />
          <div className="ticket__section">
            <div className="ticket__total"><span>{confirmed ? 'Pay at the shop' : 'Fee'}</span><strong>{confirmed ? rupees(b.service.pricePaise) : '₹0'}</strong></div>
            <p className="ticket__small">{confirmed ? 'Diagnosis fee only. The repair is quoted separately.' : 'Nothing to pay. Cancelled at no charge.'}</p>
          </div>
        </div>
      </aside>
    </div>
  );
}
