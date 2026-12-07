'use client';

import { useAuth } from '@/lib/auth';

export default function OverviewPage() {
  const { me } = useAuth();
  return (
    <div>
      <h1 className="text-xl font-semibold">Vue d’ensemble</h1>
      <p className="mt-1 text-sm text-muted">Connecté en tant que {me.user.globalName ?? me.user.username}.</p>
    </div>
  );
}
