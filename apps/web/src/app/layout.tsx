import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Toaster } from 'sonner';
import './globals.css';

export const metadata: Metadata = {
  title: 'Arasaka — Administration',
  description: 'Tableau de bord d’administration du serveur Discord Arasaka.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" className="dark">
      <body className="min-h-screen antialiased">
        {children}
        <Toaster theme="dark" position="bottom-right" toastOptions={{ className: '!border-line !bg-surface !text-fg' }} />
      </body>
    </html>
  );
}
