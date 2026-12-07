
import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { ThemeScript } from '@/src/components/ThemeScript';
import { ThemeProvider } from '@/src/context/ThemeContext';
import { SocketProvider } from '@/src/context/SocketContext';
import { AIAssistant } from '@/src/components/ai/AIAssistant';
import { SessionKeeper } from '@/src/components/SessionKeeper';

// Fonts are served from app/fonts (Latin, variable weight) instead of next/font/google,
// whose download step breaks under Turbopack when Google returns /l/font?kit= URLs.
const manrope = localFont({
  src: [{ path: './fonts/manrope-latin.woff2', weight: '200 800', style: 'normal' }],
  variable: '--font-sans',
  display: 'swap',
  fallback: ['system-ui', 'Arial', 'sans-serif'],
});

const playfair = localFont({
  src: [
    { path: './fonts/playfair-latin.woff2',        weight: '400 900', style: 'normal' },
    { path: './fonts/playfair-latin-italic.woff2', weight: '400 900', style: 'italic' },
  ],
  variable: '--font-serif',
  display: 'swap',
  fallback: ['Georgia', 'Times New Roman', 'serif'],
});

export const metadata: Metadata = {
  title: 'Harmony College',
  description: 'Nurturing Creative & Professional Talent — Harmony College, Sheger, Burayu, Ethiopia',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${manrope.variable} ${playfair.variable}`} data-theme="dark" suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body suppressHydrationWarning>
        <ThemeProvider>
          <SocketProvider>
            <SessionKeeper />
            {children}
            <AIAssistant />
          </SocketProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
