import { BookingFlow } from '@/components/BookingFlow';
import { SiteFooter, SiteHeader } from '@/components/SiteHeader';
import * as I from '@/components/Icons';

export default function Home() {
  return (
    <>
      <a className="skip-link" href="#booking">Skip to booking</a>
      <SiteHeader />
      <main>
        <section className="wrap hero">
          <h1>Book a repair diagnosis <em>in under a minute test.</em></h1>
          <p>Pick your device and an open time, and you&rsquo;re booked. You&rsquo;ll see the price before anything else, and you only give your details at the end.</p>
          <ul className="hero__facts">
            <li><I.Clock size={14} /> 30-minute appointment</li>
            <li><I.Shield size={14} /> Fixed diagnosis fee, repair quoted first</li>
            <li><I.Check size={14} /> Cancel online for free</li>
          </ul>
        </section>
        <section className="wrap" id="booking" aria-label="Book an appointment">
          <BookingFlow />
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
