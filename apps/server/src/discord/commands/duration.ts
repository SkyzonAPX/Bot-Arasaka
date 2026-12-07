import { ValidationError } from '@arasaka/core';

const UNIT_MS: Record<string, number> = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
  w: 7 * 24 * 60 * 60 * 1000,
};

/** Convertit « 30s », « 10m », « 2h », « 7d », « 1w » ou une combinaison (« 1h30m ») en millisecondes. */
export function parseDuration(input: string): number {
  const text = input.trim().toLowerCase();
  const full = /^(?:\d+[smhdw])+$/;
  if (!full.test(text)) {
    throw new ValidationError('Durée invalide. Exemples : 30s, 10m, 2h, 7d, 1w, 1h30m.');
  }
  let total = 0;
  for (const [, amount, unit] of text.matchAll(/(\d+)([smhdw])/g)) {
    total += Number(amount) * (UNIT_MS[unit as string] as number);
  }
  if (total <= 0) throw new ValidationError('La durée doit être supérieure à zéro.');
  return total;
}

export function formatDuration(ms: number): string {
  const parts: string[] = [];
  let rest = Math.round(ms / 1000);
  for (const [label, size] of [['j', 86400], ['h', 3600], ['min', 60], ['s', 1]] as const) {
    const n = Math.floor(rest / size);
    if (n > 0) parts.push(`${n} ${label}`);
    rest -= n * size;
  }
  return parts.join(' ') || '0 s';
}
