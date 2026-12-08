import type { Metadata } from 'next';
import { Bricolage_Grotesque, Instrument_Sans, JetBrains_Mono } from 'next/font/google';
import type { ReactNode } from 'react';
import { Toaster } from 'sonner';
import { ThemeProvider } from '@/components/ThemeProvider';
import './globals.css';

const heading = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-heading', display: 'swap' });
const body = Instrument_Sans({ subsets: ['latin'], variable: '--font-body', display: 'swap' });
const code = JetBrains_Mono({ subsets: ['latin'], variable: '--font-code', display: 'swap' });

export const metadata: Metadata = {
  title: 'Arasaka — Administration',
  description: 'Tableau de bord d’administration du serveur Discord Arasaka.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" className={`dark ${heading.variable} ${body.variable} ${code.variable}`}>
      <body className="min-h-screen antialiased">
        <ThemeProvider>{children}</ThemeProvider>
        <Toaster
          theme="dark"
          position="bottom-right"
          closeButton
          toastOptions={{ classNames: { toast: '!rounded-lg !border-line !bg-elevated !text-fg !shadow-pop !font-sans', description: '!text-muted' } }}
        />
      </body>
    </html>
  );
}
