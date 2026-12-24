import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@/styles/tokens.css';
import '@/styles/base.css';

export const metadata: Metadata = {
  title: { default: 'Migrax AI', template: '%s · Migrax AI' },
  description: 'ECC to S/4HANA custom code and data model assessment',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
