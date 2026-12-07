import { ShieldCheck } from 'lucide-react';
import { BrandMark } from '@/components/Sidebar';

export default function LoginPage() {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.5] [background-image:linear-gradient(var(--color-line-soft)_1px,transparent_1px),linear-gradient(90deg,var(--color-line-soft)_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_70%)]"
      />
      <div className="relative w-full max-w-sm animate-rise rounded-2xl border border-line bg-surface/90 p-8 shadow-pop backdrop-blur">
        <div className="mb-8 flex items-center gap-3">
          <BrandMark className="h-10 w-10 text-lg" />
          <div className="leading-tight">
            <p className="font-display text-lg font-semibold tracking-tight">Arasaka</p>
            <p className="text-xs text-muted">Console d’administration</p>
          </div>
        </div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Connexion au staff</h1>
        <p className="mt-2 text-[13px] text-muted">Connectez-vous avec Discord. L’accès est réservé aux membres du staff autorisés.</p>
        <a
          href="/api/v1/auth/login"
          className="mt-6 inline-flex h-10 w-full items-center justify-center rounded-md bg-accent text-sm font-medium text-accent-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.14)] transition-colors hover:bg-accent/88"
        >
          Se connecter avec Discord
        </a>
        <p className="mt-5 flex items-center gap-1.5 text-xs text-faint"><ShieldCheck className="h-3.5 w-3.5" aria-hidden />Chaque action est enregistrée dans le journal d’audit.</p>
      </div>
    </main>
  );
}
