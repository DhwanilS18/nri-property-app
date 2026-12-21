import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Geist } from 'next/font/google';
import { OfficeShell } from '@/components/OfficeShell';
import './globals.css';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Office · NRI property app',
  description: 'Owners, properties, jobs, quotes and compliance',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={geistSans.variable}>
      <body>
        <Suspense fallback={<main className="page">Loading…</main>}>
          <OfficeShell>{children}</OfficeShell>
        </Suspense>
      </body>
    </html>
  );
}
