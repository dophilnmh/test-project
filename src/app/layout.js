import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import { SessionProvider } from 'next-auth/react';
import { FloatingWhatsAppButton } from '@/components/layout/FloatingWhatsAppButton';
import { ToastContainer } from 'react-toastify';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata = {
  metadataBase: new URL('https://nimblypolls.com'),
  title: 'NimblyPolls',
  description: 'Modern voting, events, and ticketing platform',
  applicationName: 'NimblyPolls',
  icons: {
    icon: '/favicon.ico',
    shortcut: '/favicon.ico',
    apple: '/favicon.ico',
  },
  openGraph: {
    title: 'NimblyPolls',
    description: 'Modern voting, events, and ticketing platform',
    url: 'https://nimblypolls.com',
    siteName: 'NimblyPolls',
    type: 'website',
    images: [
      {
        url: '/logo.jpeg',
        width: 512,
        height: 512,
        alt: 'NimblyPolls logo',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'NimblyPolls',
    description: 'Modern voting, events, and ticketing platform',
    images: ['/logo.jpeg'],
  },
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? {
        verification: {
          google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
        },
      }
    : {}),
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <SessionProvider>
          <ToastContainer
            position="top-right"
            autoClose={6000}
            newestOnTop
            pauseOnFocusLoss
            pauseOnHover
            toastClassName="app-toast"
            theme="dark"
            style={{ zIndex: 10000 }}
            toastStyle={{
              background: '#0f1b3a',
              color: '#ffffff',
              border: '1px solid #33476e',
              borderRadius: '0.875rem',
              boxShadow: '0 16px 40px rgb(0 0 0 / 35%)',
            }}
          />
          {children}
          <FloatingWhatsAppButton />
        </SessionProvider>
      </body>
    </html>
  );
}
