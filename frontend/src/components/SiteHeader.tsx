import Link from 'next/link';

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="wrap site-header__inner">
        <Link href="/" className="wordmark" aria-label="ROVE Repair, start a new booking">
          <span className="wordmark__mark" aria-hidden="true">R</span>
          <span>ROVE <em>Repair</em></span>
        </Link>
        <p className="site-header__meta">Open Mon&ndash;Sat &middot; Times in IST</p>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap site-footer__inner">
        <p>ROVE Repair is a fictional shop for a design exercise. No payment is taken and no emails are sent.</p>
        <Link href="/legacy">Compare with the old booking form &rarr;</Link>
      </div>
    </footer>
  );
}
