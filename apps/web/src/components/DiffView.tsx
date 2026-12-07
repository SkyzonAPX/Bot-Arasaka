import { ArrowRight } from 'lucide-react';

type Json = unknown;

function isObj(v: Json): v is Record<string, Json> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const show = (v: Json): string => (v === undefined ? '—' : typeof v === 'string' ? v : JSON.stringify(v));

export interface DiffRow { key: string; kind: 'added' | 'removed' | 'changed' | 'same'; before?: Json; after?: Json }

/** Compare deux valeurs d'audit : clé par clé pour les objets, valeur entière sinon. Exporté pour les tests. */
export function diffValues(oldValue: Json, newValue: Json): DiffRow[] {
  if (isObj(oldValue) || isObj(newValue)) {
    const a = isObj(oldValue) ? oldValue : {};
    const b = isObj(newValue) ? newValue : {};
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().map((key) => {
      const inA = key in a;
      const inB = key in b;
      if (inA && !inB) return { key, kind: 'removed', before: a[key] };
      if (!inA && inB) return { key, kind: 'added', after: b[key] };
      return JSON.stringify(a[key]) === JSON.stringify(b[key]) ? { key, kind: 'same', before: a[key], after: b[key] } : { key, kind: 'changed', before: a[key], after: b[key] };
    });
  }
  const kind = oldValue == null && newValue == null ? 'same' : oldValue == null ? 'added' : newValue == null ? 'removed' : JSON.stringify(oldValue) === JSON.stringify(newValue) ? 'same' : 'changed';
  return [{ key: 'Valeur', kind, before: oldValue, after: newValue }];
}

/** Diff lisible : anciennes valeurs en rouge, nouvelles en vert, champs inchangés repliés. */
export function DiffView({ oldValue, newValue }: { oldValue: Json; newValue: Json }) {
  const rows = diffValues(oldValue, newValue);
  const changed = rows.filter((r) => r.kind !== 'same');
  const same = rows.length - changed.length;
  return (
    <div className="overflow-hidden rounded-lg border border-line text-[12.5px]">
      {changed.map((r) => (
        <div key={r.key} className="grid grid-cols-[minmax(0,7rem)_1fr] gap-x-3 border-b border-line-soft px-3 py-2 last:border-0">
          <span className="truncate font-mono text-[11.5px] text-muted" title={r.key}>{r.key}</span>
          <span className="min-w-0 space-y-1 break-words font-mono">
            {r.kind !== 'added' && <span className="flex items-start gap-1.5 rounded bg-danger/10 px-1.5 py-0.5 text-danger"><span aria-hidden>−</span><span className="min-w-0 break-all">{show(r.before)}</span></span>}
            {r.kind !== 'removed' && <span className="flex items-start gap-1.5 rounded bg-success/10 px-1.5 py-0.5 text-success"><span aria-hidden>+</span><span className="min-w-0 break-all">{show(r.after)}</span></span>}
          </span>
        </div>
      ))}
      {changed.length === 0 && <p className="flex items-center gap-2 px-3 py-2 text-muted"><ArrowRight className="h-3.5 w-3.5" aria-hidden />Aucune différence.</p>}
      {same > 0 && changed.length > 0 && <p className="bg-elevated/50 px-3 py-1.5 text-[11.5px] text-faint">{same} champ{same > 1 ? 's' : ''} inchangé{same > 1 ? 's' : ''}</p>}
    </div>
  );
}
