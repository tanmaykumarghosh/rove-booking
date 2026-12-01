import type { Metadata } from 'next';
import { BookingView } from '@/components/BookingView';
import { SiteFooter, SiteHeader } from '@/components/SiteHeader';

export const metadata: Metadata = { title: 'Your booking — ROVE Repair', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function BookingPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ new?: string }> }) {
  const { token } = await params;
  const { new: isNew } = await searchParams;
  return (
    <>
      <SiteHeader />
      <main className="wrap booking-page">
        <BookingView token={token} justBooked={isNew === '1'} />
      </main>
      <SiteFooter />
    </>
  );
}
