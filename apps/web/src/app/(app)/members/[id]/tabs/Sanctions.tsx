import { SanctionTable } from '@/components/SanctionTable';
import type { SanctionRow } from '@/lib/types';

export function Sanctions({ rows, canRevert, onRevert }: { rows: SanctionRow[]; canRevert: boolean; onRevert: (s: SanctionRow) => void }) {
  return rows.length === 0 ? <p className="text-sm text-muted">Aucune sanction enregistrée.</p> : <SanctionTable hideTarget rows={rows} canRevert={canRevert} onRevert={onRevert} />;
}
