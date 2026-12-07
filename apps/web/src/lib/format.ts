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
