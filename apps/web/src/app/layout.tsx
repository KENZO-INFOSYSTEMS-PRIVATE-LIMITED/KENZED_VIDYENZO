import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Vidyenzo',
  description: 'Education ERP by Kenzo Infosystems Private Limited',
  manifest: '/app.webmanifest',
  icons: {
    icon: '/assets/icon.svg',
    apple: '/assets/icon-192.png',
  },
};

export const viewport: Viewport = {
  themeColor: '#16302b',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <noscript>Vidyenzo needs JavaScript.</noscript>
      </body>
    </html>
  );
}
