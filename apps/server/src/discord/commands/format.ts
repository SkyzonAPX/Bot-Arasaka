import { TIMELINE_CATEGORY_META, type TimelineItem } from '@arasaka/shared';

export const ts = (d: Date | null | undefined) => (d ? `<t:${Math.floor(d.getTime() / 1000)}:R>` : 'inconnu');
export const tsFull = (d: Date) => `<t:${Math.floor(d.getTime() / 1000)}:f>`;

const EMOJI: Record<string, string> = {
  member: '👤', message: '💬', voice: '🎙️', role: '🛡️', nickname: '🏷️', sanction: '⚖️', note: '📝', staff: '🧰', ticket: '🎫', automation: '🤖',
};

export function timelineLine(i: TimelineItem): string {
  const meta = TIMELINE_CATEGORY_META[i.category];
  const origin = i.origin === 'inferred' ? ' *(déduit)*' : '';
  const by = i.actorId && i.origin === 'staff' ? ` — par <@${i.actorId}>` : '';
  const c = i.caseNumber ? ` (cas #${i.caseNumber})` : '';
  return `${EMOJI[i.category] ?? '•'} ${tsFull(i.at)} **${meta.label}** — ${i.title}${c}${by}${origin}`;
}

/** Barres de texte pour afficher une répartition dans un embed. */
export function bars(values: number[], labels: string[]): string {
  const max = Math.max(1, ...values);
  return values.map((v, k) => `\`${labels[k]?.padEnd(5) ?? ''}\` ${'█'.repeat(Math.round((v / max) * 12)) || '▏'} ${v}`).join('\n');
}

export const fmtDuration = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
};
