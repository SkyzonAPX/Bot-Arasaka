import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ValidationError } from '../errors';

export interface SearchHit {
  kind: 'sanction' | 'ticket';
  id: string;
  /** Numéro de cas ou de ticket. */
  number: number;
  title: string;
  subtitle: string;
  href: string;
  at: Date;
}

const LIMIT = 5;

/**
 * Recherche universelle côté serveur pour la palette Ctrl+K : sanctions (numéro de cas, motif, membre ciblé)
 * et tickets (numéro, sujet). Chaque famille n'est interrogée que si l'acteur en a la permission ;
 * les membres restent servis par /members.
 */
export async function globalSearch(ctx: ServiceContext, actor: Actor, rawQuery: string): Promise<SearchHit[]> {
  const q = rawQuery.trim().replace(/^#/, '');
  if (q.length < 1 || q.length > 100) throw new ValidationError('La recherche doit contenir entre 1 et 100 caractères.');
  const grants = await ctx.grantsFor(actor);
  const asNumber = /^\d{1,9}$/.test(q) ? Number(q) : null;
  const hits: SearchHit[] = [];

  if (grants.has('sanction.view') && (asNumber !== null || q.length >= 3)) {
    const snowflake = /^\d{15,25}$/.test(q);
    const rows = await ctx.prisma.sanction.findMany({
      where: {
        guildId: ctx.guildId,
        OR: [
          ...(asNumber !== null && !snowflake ? [{ caseNumber: asNumber }] : []),
          ...(snowflake ? [{ targetId: q }] : []),
          ...(q.length >= 3 ? [{ reason: { contains: q, mode: 'insensitive' as const } }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: LIMIT,
      select: { id: true, caseNumber: true, type: true, targetId: true, reason: true, createdAt: true },
    });
    for (const s of rows) {
      hits.push({
        kind: 'sanction', id: s.id, number: s.caseNumber, title: `Cas #${s.caseNumber} · ${s.type}`,
        subtitle: s.reason ? s.reason.slice(0, 80) : `Membre ${s.targetId}`, href: `/members/${s.targetId}`, at: s.createdAt,
      });
    }
  }

  if (grants.has('ticket.read') && (asNumber !== null || q.length >= 3)) {
    const rows = await ctx.prisma.ticket.findMany({
      where: {
        guildId: ctx.guildId,
        OR: [
          ...(asNumber !== null ? [{ number: asNumber }] : []),
          ...(q.length >= 3 ? [{ subject: { contains: q, mode: 'insensitive' as const } }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: LIMIT,
      select: { id: true, number: true, subject: true, status: true, createdAt: true },
    });
    for (const t of rows) {
      hits.push({ kind: 'ticket', id: t.id, number: t.number, title: `Ticket #${t.number}`, subtitle: `${t.subject ?? 'Sans sujet'} · ${t.status}`, href: `/tickets/${t.id}`, at: t.createdAt });
    }
  }
  return hits;
}
