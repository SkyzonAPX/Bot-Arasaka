export function StatCard({ label, value, hint, delta }: { label: string; value: string | number; hint?: string; delta?: { diff: number; pct: number | null } }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl font-semibold tabular-nums">{value}</p>
      {delta && (
        <p className={`mt-1 text-xs ${delta.diff > 0 ? 'text-success' : delta.diff < 0 ? 'text-danger' : 'text-muted'}`}>
          {delta.diff > 0 ? '+' : ''}{delta.diff}{delta.pct !== null ? ` (${delta.pct > 0 ? '+' : ''}${delta.pct} %)` : ''} vs période précédente
        </p>
      )}
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}
