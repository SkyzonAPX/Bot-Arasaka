export const SANCTION_LABELS: Record<string, string> = {
  WARN: 'Avertissement',
  TIMEOUT: 'Exclusion temporaire',
  KICK: 'Expulsion',
  BAN: 'Bannissement',
  UNBAN: 'Débannissement',
  SOFTBAN: 'Softban',
  PURGE: 'Purge',
  LOCK: 'Verrouillage',
  UNLOCK: 'Déverrouillage',
  SLOWMODE: 'Mode lent',
  NICKNAME: 'Pseudonyme',
  ROLE: 'Rôle',
  VOICE_DISCONNECT: 'Déconnexion vocale',
  CUSTOM: 'Autre',
};

export const STATUS_LABELS: Record<string, string> = { ACTIVE: 'Active', EXPIRED: 'Expirée', REVERTED: 'Annulée', DONE: 'Terminée' };

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' });
}

/** Convertit « 30m », « 2h », « 7d », « 1w » en millisecondes ; null si invalide. */
export function parseDurationInput(input: string): number | null {
  const text = input.trim().toLowerCase();
  if (!/^(?:\d+[smhdw])+$/.test(text)) return null;
  const unit: Record<string, number> = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5 };
  let total = 0;
  for (const [, n, u] of text.matchAll(/(\d+)([smhdw])/g)) total += Number(n) * (unit[u as string] as number);
  return total > 0 ? total : null;
}

export function formatDay(value: string | Date): string {
  return new Date(value).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
}

export function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

/** Échappe une cellule CSV et neutralise les formules tableur. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Déclenche le téléchargement d'un contenu généré côté navigateur. */
export function downloadText(filename: string, content: string, type = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
