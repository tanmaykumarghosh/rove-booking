'use client';

/**
 * v1 — THE ORIGINAL CUSTOMER-FACING FORM (reproduced for comparison).
 * Problems reproduced on purpose (see docs/UI-RESOLUTION.md):
 *  - unexplained service codes, no price/duration
 *  - contact details demanded before any availability is shown
 *  - slot list shows raw timestamps, doesn't mark booked times
 *  - vague confirmation shown even when the booking FAILED (the "two people promised one slot" bug)
 *  - no booking link, no reference, no way to view or cancel
 *  - every click sends a new request (no retry safety)
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import s from './legacy.module.css';

interface Slot { id: string; startsAt: string }

export default function LegacyForm() {
  const [slots, setSlots] = useState<Slot[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    fetch('/api/slots').then((r) => r.json()).then((d) => setSlots(d.slots ?? [])).catch(() => setSlots([]));
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setErr('');
    if (!f.get('fname') || !f.get('email') || !f.get('phone') || !f.get('svc') || !f.get('slot')) {
      setErr('Error: Please fill all required fields.');
      return;
    }
    try {
      // Phone/address/comments are collected and then thrown away.
      await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ serviceId: f.get('svc'), slotId: f.get('slot'), name: f.get('fname'), email: f.get('email') }),
      });
    } catch {
      /* swallowed */
    }
    // The legacy form ignores the response entirely: a lost race still shows "submitted".
    setMsg('Thank you. Your request has been submitted. Our team will get back to you.');
  }

  return (
    <>
      <div className={s.compare} role="note">
        <span><strong>v1 &middot; Original form</strong>, reproduced to compare against. Its problems are intentional.</span>
        <Link href="/">See the redesigned booking flow &rarr;</Link>
      </div>
      <div className={s.page}>
        <div className={s.box}>
          <h1 className={s.title}>Service Booking Request Form</h1>
          <form className={s.body} onSubmit={onSubmit}>
            <p className={s.intro}>Please fill the below form to request a service appointment. Fields marked * are mandatory.</p>
            <div className={s.row}><label>Full Name <span className={s.req}>*</span></label><input name="fname" /></div>
            <div className={s.row}><label>Email ID <span className={s.req}>*</span></label><input name="email" /></div>
            <div className={s.row}><label>Mobile No <span className={s.req}>*</span></label><input name="phone" /></div>
            <div className={s.row}><label>Address</label><textarea name="addr" /></div>
            <div className={s.row}>
              <label>Service Type <span className={s.req}>*</span></label>
              <select name="svc" defaultValue="">
                <option value="">-- Select --</option>
                <option value="phone-diagnosis">SVC-PH-DX</option>
                <option value="laptop-diagnosis">SVC-LT-DX</option>
              </select>
            </div>
            <div className={s.row}>
              <label>Preferred Slot <span className={s.req}>*</span></label>
              <select name="slot" defaultValue="">
                <option value="">-- Select --</option>
                {slots.map((sl) => <option key={sl.id} value={sl.id}>{sl.startsAt}</option>)}
              </select>
            </div>
            <div className={s.row}><label>Comments</label><textarea name="comments" /></div>
            <button className={s.submit} type="submit">Submit</button>
            {err && <p className={s.err}>{err}</p>}
            {msg && <p className={s.msg}>{msg}</p>}
            <p className={s.fine}>Charges applicable as per service. Slot subject to availability. Management reserves the right to reschedule.</p>
          </form>
        </div>
      </div>
    </>
  );
}
