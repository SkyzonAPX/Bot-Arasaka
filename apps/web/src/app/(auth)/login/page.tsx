export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-lg border border-line bg-surface p-8">
        <div className="mb-6 flex items-center gap-2">
          <span className="h-7 w-1.5 rounded-sm bg-accent" aria-hidden />
          <span className="text-sm font-semibold tracking-[0.25em]">ARASAKA</span>
        </div>
        <h1 className="text-lg font-semibold">Administration du serveur</h1>
        <p className="mt-2 text-sm text-muted">Connectez-vous avec Discord. L’accès est réservé au staff autorisé.</p>
        <a
          href="/api/v1/auth/login"
          className="mt-6 inline-flex h-10 w-full items-center justify-center rounded-md bg-accent text-sm font-medium text-accent-fg hover:bg-accent/85"
        >
          Se connecter avec Discord
        </a>
      </div>
    </main>
  );
}
