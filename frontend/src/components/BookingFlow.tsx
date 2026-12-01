'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api, ApiError, Service, Slot } from '@/lib/api';
import { browserTz, dayKey, dayLabel, differsFromShop, longDay, relativeDay, rupees, timeLabel } from '@/lib/format';
import { loadSaved, saveBooking, SavedBooking } from '@/lib/saved-booking';
import * as I from './Icons';

type Load<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: T };
type Field = 'serviceId' | 'slotId' | 'name' | 'email';
type Errors = Partial<Record<Field, string>>;
type Banner =
  | { kind: 'conflict'; title: string; message: string; alternatives: Omit<Slot, 'available'>[] }
  | { kind: 'error'; title: string; message: string; retryable: boolean };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validate(v: { serviceId: string | null; slotId: string | null; name: string; email: string }): Errors {
  const e: Errors = {};
  if (!v.serviceId) e.serviceId = 'Choose which device needs diagnosing.';
  if (!v.slotId) e.slotId = 'Choose an appointment time.';
  if (v.name.trim().length < 2) e.name = v.name.trim() ? 'Enter at least 2 characters.' : 'Enter your name so the technician knows who to expect.';
  if (!EMAIL_RE.test(v.email.trim())) e.email = v.email.trim() ? 'That doesn’t look like an email. Try name@example.com.' : 'Enter your email.';
  return e;
}

const FIELD_ORDER: Field[] = ['serviceId', 'slotId', 'name', 'email'];
const FIELD_LABEL: Record<Field, string> = { serviceId: 'Service', slotId: 'Appointment time', name: 'Name', email: 'Email' };
const FIELD_TARGET: Record<Field, string> = { serviceId: 'service-group', slotId: 'slot-group', name: 'name', email: 'email' };

export function BookingFlow() {
  const router = useRouter();
  const [services, setServices] = useState<Load<Service[]>>({ state: 'loading' });
  const [slots, setSlots] = useState<Load<Slot[]>>({ state: 'loading' });
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [slotId, setSlotId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [showSummary, setShowSummary] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [saved, setSaved] = useState<SavedBooking | null>(null);
  const [localTz, setLocalTz] = useState<string | null>(null);

  const bannerRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  // One idempotency key per distinct request body. Retrying the same details reuses the key,
  // so a double-click, a flaky network or a "Try again" can never create a second booking.
  const keys = useRef(new Map<string, string>());

  const loadSlots = useCallback(async (quiet = false) => {
    if (!quiet) setSlots({ state: 'loading' });
    try {
      const { slots } = await api.slots();
      setSlots({ state: 'ready', data: slots });
      return slots;
    } catch (e) {
      if (!quiet) setSlots({ state: 'error', message: (e as ApiError).message });
      return null;
    }
  }, []);

  const loadServices = useCallback(async () => {
    setServices({ state: 'loading' });
    try {
      setServices({ state: 'ready', data: (await api.services()).services });
    } catch (e) {
      setServices({ state: 'error', message: (e as ApiError).message });
    }
  }, []);

  useEffect(() => {
    loadServices();
    loadSlots();
    const s = loadSaved();
    if (s && s.status === 'confirmed' && new Date(s.startsAt).getTime() > Date.now()) setSaved(s);
    const tz = browserTz();
    if (differsFromShop(tz)) setLocalTz(tz);
    // Refresh availability when the customer comes back to the tab, so they rarely pick a stale time.
    const onFocus = () => loadSlots(true);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadServices, loadSlots]);

  const service = services.state === 'ready' ? services.data.find((s) => s.id === serviceId) ?? null : null;
  const slot = slots.state === 'ready' ? slots.data.find((s) => s.id === slotId) ?? null : null;

  const clientErrors = validate({ serviceId, slotId, name, email });
  const visibleError = (f: Field) => serverErrors[f] ?? (touched[f] || showSummary ? clientErrors[f] : undefined);

  const days = useMemo(() => {
    if (slots.state !== 'ready') return [];
    const groups = new Map<string, Slot[]>();
    for (const s of slots.data) groups.set(dayKey(s.startsAt), [...(groups.get(dayKey(s.startsAt)) ?? []), s]);
    return [...groups.values()];
  }, [slots]);
  const soonestId = slots.state === 'ready' ? slots.data.find((s) => s.available)?.id : undefined;
  const openCount = slots.state === 'ready' ? slots.data.filter((s) => s.available).length : 0;

  function focusField(f: Field) {
    const el = document.getElementById(FIELD_TARGET[f]);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const focusable = el.matches('input') ? el : el.querySelector<HTMLInputElement>('input:checked:not(:disabled), input:not(:disabled)');
    focusable?.focus({ preventScroll: true });
  }

  function chooseSlot(id: string) {
    setSlotId(id);
    setServerErrors((e) => ({ ...e, slotId: undefined }));
    if (banner?.kind === 'conflict') setBanner(null);
  }

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (submitting) return;
    const errs = validate({ serviceId, slotId, name, email });
    setServerErrors({});
    if (Object.keys(errs).length) {
      setShowSummary(true);
      setBanner(null);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    const body = { serviceId: serviceId!, slotId: slotId!, name: name.trim(), email: email.trim().toLowerCase() };
    const fingerprint = JSON.stringify(body);
    if (!keys.current.has(fingerprint)) keys.current.set(fingerprint, crypto.randomUUID());

    setSubmitting(true);
    setBanner(null);
    try {
      const res = await api.createBooking(body, keys.current.get(fingerprint)!);
      saveBooking({ token: res.token, reference: res.booking.reference, startsAt: res.booking.slot.startsAt, serviceName: res.booking.service.name, status: 'confirmed' });
      router.push(`/b/${res.token}?new=1`);
      return; // keep the button in its busy state while we navigate
    } catch (err) {
      const ae = err as ApiError;
      const code = ae.body?.code;
      if (code === 'SLOT_TAKEN' || code === 'SLOT_IN_PAST' || code === 'UNKNOWN_SLOT') {
        setSlotId(null);
        await loadSlots(true);
        setBanner({
          kind: 'conflict',
          title: code === 'SLOT_TAKEN' ? 'That time was just booked by someone else' : 'That time is no longer available',
          message: 'Nothing has been booked yet and your name and email are still filled in. Pick one of these nearby times:',
          alternatives: ae.body.alternatives ?? [],
        });
      } else if (code === 'VALIDATION_FAILED' && ae.body.fields) {
        setServerErrors(ae.body.fields as Errors);
        setShowSummary(true);
      } else {
        setBanner({
          kind: 'error',
          title: ae.network ? 'We couldn’t reach the shop' : 'Your booking didn’t go through',
          message: `${ae.message} Your details are still here, and trying again won’t create a second booking.`,
          retryable: true,
        });
      }
      setSubmitting(false);
      requestAnimationFrame(() => bannerRef.current?.focus());
    }
  }

  const summaryErrors = showSummary ? FIELD_ORDER.filter((f) => visibleError(f)) : [];

  return (
    <>
      {saved && (
        <div className="returning" role="region" aria-label="Your existing booking">
          <p>
            You already have a <strong>{saved.serviceName.toLowerCase()}</strong> booked for{' '}
            <strong>{dayLabel(saved.startsAt)} at {timeLabel(saved.startsAt)}</strong>.
          </p>
          <div className="returning__actions">
            <Link className="btn btn--primary btn--small" href={`/b/${saved.token}`}>View booking</Link>
            <button type="button" className="btn btn--ghost btn--small" onClick={() => setSaved(null)}>Book another</button>
          </div>
        </div>
      )}

      <form className="flow" onSubmit={submit} noValidate aria-busy={submitting}>
        <div>
          {/* ---------- 1. Service ---------- */}
          <fieldset className="step" id="service-group" aria-describedby={visibleError('serviceId') ? 'service-error' : undefined}>
            <legend className="step__head">
              <span className="step__num" data-done={!!service} aria-hidden="true">{service ? <I.Check size={14} /> : 1}</span>
              <span className="step__title">What needs looking at?</span>
            </legend>
            {services.state === 'loading' && (
              <div className="services" aria-hidden="true">
                <div className="skeleton" style={{ height: 210 }} />
                <div className="skeleton" style={{ height: 210 }} />
              </div>
            )}
            {services.state === 'loading' && <p className="visually-hidden" role="status">Loading services…</p>}
            {services.state === 'error' && (
              <div className="alert alert--danger" role="alert">
                <I.Alert />
                <div className="alert__body">
                  <strong>Services didn&rsquo;t load</strong>
                  <p>{services.message}</p>
                  <div className="alert__actions"><button type="button" className="btn btn--secondary btn--small" onClick={loadServices}><I.Refresh /> Try again</button></div>
                </div>
              </div>
            )}
            {services.state === 'ready' && (
              <>
                <div className="services">
                  {services.data.map((s) => (
                    <label className="choice" key={s.id}>
                      <input
                        type="radio"
                        name="service"
                        value={s.id}
                        checked={serviceId === s.id}
                        onChange={() => { setServiceId(s.id); setTouched((t) => ({ ...t, serviceId: true })); }}
                        aria-label={`${s.name}, ${rupees(s.pricePaise)}, ${s.durationMinutes} minutes`}
                        aria-describedby={`svc-${s.id}-desc`}
                      />
                      <div className="service-card">
                        <div className="service-card__top">
                          <div style={{ display: 'flex', gap: '0.7rem', alignItems: 'center' }}>
                            <span className="radio-dot" aria-hidden="true" />
                            <span className="service-card__name">{s.name}</span>
                          </div>
                          <div className="service-card__price">
                            <strong>{rupees(s.pricePaise)}</strong>
                            <span>{s.durationMinutes} min</span>
                          </div>
                        </div>
                        <p className="service-card__summary" id={`svc-${s.id}-desc`}>{s.summary}</p>
                        <ul>
                          {s.includes.map((line) => <li key={line}><I.Check size={14} />{line}</li>)}
                        </ul>
                      </div>
                    </label>
                  ))}
                </div>
                <p className="fee-note"><I.Info /> <span><strong>The price is the diagnosis fee, not the repair.</strong> After 30 minutes you get a written quote for the repair. You decide whether to go ahead, and there&rsquo;s no obligation. You pay the fee at the shop.</span></p>
              </>
            )}
            {visibleError('serviceId') && <p className="field__error group-error" id="service-error"><I.Alert size={14} />{visibleError('serviceId')}</p>}
          </fieldset>

          {/* ---------- 2. Time ---------- */}
          <fieldset className="step" id="slot-group" aria-describedby={visibleError('slotId') ? 'slot-error' : 'slot-hint'}>
            <legend className="step__head">
              <span className="step__num" data-done={!!slot} aria-hidden="true">{slot ? <I.Check size={14} /> : 2}</span>
              <span className="step__title">Pick a time</span>
            </legend>
            <p className="step__hint" id="slot-hint">
              {slots.state === 'ready' && openCount > 0
                ? `${openCount} open ${openCount === 1 ? 'time' : 'times'} with our technician. All times are India Standard Time (IST).`
                : 'All times are India Standard Time (IST).'}
            </p>

            {banner?.kind === 'conflict' && (
              <div className="alert alert--warn" role="alert" tabIndex={-1} ref={bannerRef} style={{ marginBottom: '1rem' }}>
                <I.Alert />
                <div className="alert__body">
                  <strong>{banner.title}</strong>
                  <p>{banner.message}</p>
                  {banner.alternatives.length > 0 ? (
                    <div className="alert__actions">
                      {banner.alternatives.map((a) => (
                        <button key={a.id} type="button" className="btn btn--secondary btn--small" onClick={() => { chooseSlot(a.id); requestAnimationFrame(() => submitRef.current?.focus()); }}>
                          {relativeDay(a.startsAt) || dayLabel(a.startsAt)}, {timeLabel(a.startsAt)}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p style={{ marginTop: '0.5rem' }}>There are no other open times right now. New times are added every day, so please check back tomorrow.</p>
                  )}
                </div>
              </div>
            )}

            {slots.state === 'loading' && (
              <>
                <div className="days" aria-hidden="true">
                  {[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 150 }} />)}
                </div>
                <p className="visually-hidden" role="status">Loading available times…</p>
              </>
            )}
            {slots.state === 'error' && (
              <div className="alert alert--danger" role="alert">
                <I.Alert />
                <div className="alert__body">
                  <strong>We couldn&rsquo;t load available times</strong>
                  <p>{slots.message}</p>
                  <div className="alert__actions"><button type="button" className="btn btn--secondary btn--small" onClick={() => loadSlots()}><I.Refresh /> Try again</button></div>
                </div>
              </div>
            )}
            {slots.state === 'ready' && openCount === 0 && (
              <div className="empty">
                <h3>No open times in the next few days</h3>
                <p>Every appointment is booked right now. Cancellations free up times, and new days are added daily.</p>
                <button type="button" className="btn btn--secondary" onClick={() => loadSlots()}><I.Refresh /> Check again</button>
              </div>
            )}
            {slots.state === 'ready' && openCount > 0 && (
              <div className="days">
                {days.map((daySlots) => {
                  const first = daySlots[0].startsAt;
                  const rel = relativeDay(first);
                  const free = daySlots.filter((s) => s.available).length;
                  return (
                    <div className="day" key={dayKey(first)} role="group" aria-label={`${rel ? rel + ', ' : ''}${longDay(first)}`}>
                      <div className="day__label">
                        <strong>{rel || dayLabel(first).split(',')[0]} <span style={{ fontWeight: 500 }}>&middot; {dayLabel(first).split(', ')[1] ?? ''}</span></strong>
                        <span>{free ? `${free} open` : 'Full'}</span>
                      </div>
                      <div className="day__slots">
                        {daySlots.map((s) => (
                          <label className="slot" key={s.id}>
                            <input
                              type="radio"
                              name="slot"
                              value={s.id}
                              disabled={!s.available}
                              checked={slotId === s.id}
                              onChange={() => { chooseSlot(s.id); setTouched((t) => ({ ...t, slotId: true })); }}
                              aria-label={`${longDay(s.startsAt)}, ${timeLabel(s.startsAt)} to ${timeLabel(s.endsAt)} IST${s.available ? '' : ', already booked'}${s.id === soonestId ? ', soonest available' : ''}`}
                            />
                            <span className="slot__face" aria-hidden="true">
                              {s.available ? <span>{timeLabel(s.startsAt)}</span> : <span className="slot__taken-time">{timeLabel(s.startsAt)}</span>}
                              {!s.available && <span className="slot__tag slot__tag--taken">Booked</span>}
                              {s.id === soonestId && <span className="slot__tag slot__tag--soonest">Soonest</span>}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {slot && localTz && (
              <p className="tz-hint" role="status"><I.Clock size={14} /> That&rsquo;s <strong>{timeLabel(slot.startsAt, localTz)}</strong> where you are ({localTz.replace('_', ' ')}).</p>
            )}
            {visibleError('slotId') && <p className="field__error group-error" id="slot-error"><I.Alert size={14} />{visibleError('slotId')}</p>}
          </fieldset>

          {/* ---------- 3. Details ---------- */}
          <fieldset className="step">
            <legend className="step__head">
              <span className="step__num" data-done={!clientErrors.name && !clientErrors.email} aria-hidden="true">{!clientErrors.name && !clientErrors.email ? <I.Check size={14} /> : 3}</span>
              <span className="step__title">Your details</span>
            </legend>
            <p className="step__hint">Just two things, so we know who to expect. No account and no password.</p>

            {summaryErrors.length > 0 && (
              <div className="alert alert--danger error-summary" role="alert" tabIndex={-1} ref={summaryRef} style={{ marginBottom: '1rem' }}>
                <I.Alert />
                <div className="alert__body">
                  <strong>{summaryErrors.length === 1 ? 'One thing to fix before booking' : `${summaryErrors.length} things to fix before booking`}</strong>
                  <ul>
                    {summaryErrors.map((f) => (
                      <li key={f}><a href={`#${FIELD_TARGET[f]}`} onClick={(e) => { e.preventDefault(); focusField(f); }}>{FIELD_LABEL[f]}</a>: {visibleError(f)}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            <div className="fields">
              <div className="field">
                <label htmlFor="name">Full name</label>
                <input
                  id="name"
                  className="input"
                  autoComplete="name"
                  value={name}
                  maxLength={80}
                  onChange={(e) => { setName(e.target.value); setServerErrors((s) => ({ ...s, name: undefined })); }}
                  onBlur={() => setTouched((t) => ({ ...t, name: true }))}
                  aria-invalid={!!visibleError('name')}
                  aria-describedby={visibleError('name') ? 'name-error' : undefined}
                />
                {visibleError('name') && <p className="field__error" id="name-error"><I.Alert size={14} />{visibleError('name')}</p>}
              </div>
              <div className="field">
                <label htmlFor="email">Email</label>
                <input
                  id="email"
                  className="input"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  spellCheck={false}
                  value={email}
                  maxLength={254}
                  onChange={(e) => { setEmail(e.target.value); setServerErrors((s) => ({ ...s, email: undefined })); }}
                  onBlur={() => setTouched((t) => ({ ...t, email: true }))}
                  aria-invalid={!!visibleError('email')}
                  aria-describedby={`email-help${visibleError('email') ? ' email-error' : ''}`}
                />
                <span className="field__help" id="email-help">Used only for this booking. (This demo doesn&rsquo;t send email.)</span>
                {visibleError('email') && <p className="field__error" id="email-error"><I.Alert size={14} />{visibleError('email')}</p>}
              </div>
            </div>
          </fieldset>
        </div>

        {/* ---------- Summary ticket + submit ---------- */}
        <aside className="flow__aside" aria-label="Booking summary">
          <div className="ticket">
            <div className="ticket__section">
              <p className="ticket__eyebrow">Your appointment</p>
              <dl>
                <dt>Service</dt>
                <dd className={service ? '' : 'is-empty'}>{service?.name ?? 'Not chosen yet'}</dd>
                <dt>Date</dt>
                <dd className={slot ? '' : 'is-empty'}>{slot ? `${relativeDay(slot.startsAt) ? relativeDay(slot.startsAt) + ', ' : ''}${dayLabel(slot.startsAt)}` : 'Not chosen yet'}</dd>
                <dt>Time</dt>
                <dd className={slot ? '' : 'is-empty'}>{slot ? `${timeLabel(slot.startsAt)} – ${timeLabel(slot.endsAt)} IST` : '—'}</dd>
                <dt>Length</dt>
                <dd>30 minutes</dd>
              </dl>
            </div>
            <div className="ticket__perf" aria-hidden="true" />
            <div className="ticket__section">
              <div className="ticket__total">
                <span>Pay at the shop</span>
                <strong>{service ? rupees(service.pricePaise) : '—'}</strong>
              </div>
              <p className="ticket__small">Diagnosis fee only. You get a written repair quote before any work starts. Nothing is charged now.</p>

              {banner?.kind === 'error' && (
                <div className="alert alert--danger" role="alert" tabIndex={-1} ref={bannerRef} style={{ marginTop: '1rem' }}>
                  <I.Alert />
                  <div className="alert__body">
                    <strong>{banner.title}</strong>
                    <p>{banner.message}</p>
                  </div>
                </div>
              )}

              <div className="submit-area">
                <button ref={submitRef} type="submit" className="btn btn--primary btn--block" disabled={submitting}>
                  {submitting ? (<><span className="spinner" aria-hidden="true" /> Booking your time…</>) : banner?.kind === 'error' ? 'Try booking again' : 'Confirm booking'}
                </button>
                <p className="reassure"><span>Free cancellation online</span><span>No payment now</span><span>No account needed</span></p>
                <p className="visually-hidden" role="status" aria-live="polite">{submitting ? 'Booking your appointment, please wait.' : ''}</p>
              </div>
            </div>
          </div>
        </aside>
      </form>
    </>
  );
}
