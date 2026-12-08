import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { detectAuditAnomalies } from './auditAnomalies';

export interface NotificationItem {
  id: string;
  kind: 'security' | 'ticket' | 'audit' | 'system' | 'report';
  level: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
  href: string;
  at: Date;
  unread: boolean;
}

const DAY = 86_400_000;
const LIMIT = 15;

/**
 * Centre de notifications : flux dérivé des données réelles (alertes de sécurité des 7 derniers jours,
 * tickets ouverts sans responsable), filtré par les permissions de l'acteur. L'état « lu » est enregistré par utilisateur.
 */
export async function listNotifications(ctx: ServiceContext, actor: Actor): Promise<{ items: NotificationItem[]; unread: number; seenAt: Date | null }> {
  const grants = await ctx.grantsFor(actor);
  const user = await ctx.prisma.user.findUnique({ where: { id: actor.discordUserId }, select: { notificationsSeenAt: true } });
  const seenAt = user?.notificationsSeenAt ?? null;
  const since = new Date(ctx.now().getTime() - 7 * DAY);
  const items: NotificationItem[] = [];

  if (grants.has('security.read')) {
    const events = await ctx.prisma.securityEvent.findMany({
      where: { guildId: ctx.guildId, createdAt: { gte: since }, level: { in: ['warning', 'critical'] } },
      orderBy: { createdAt: 'desc' }, take: LIMIT,
    });
    for (const e of events) {
      items.push({
        id: `sec:${e.id}`, kind: 'security', level: e.level === 'critical' ? 'critical' : 'warning',
        title: `Alerte sécurité · ${e.kind}`, detail: e.summary, href: '/security', at: e.createdAt, unread: !seenAt || e.createdAt > seenAt,
      });
    }
  }
  if (grants.has('audit.read')) {
    for (const a of await detectAuditAnomalies(ctx)) {
      items.push({
        id: `aud:${a.kind}:${a.actorId}`, kind: 'audit', level: 'warning',
        title: a.kind === 'staff_spike' ? 'Activité de modération inhabituelle' : 'Refus de permission répétés',
        detail: a.summary, href: '/audit', at: a.lastAt, unread: !seenAt || a.lastAt > seenAt,
      });
    }
  }
  if (grants.has('bot.settings')) {
    // Fiabilité : tâches planifiées (levée de sanction, rôle temporaire…) définitivement en échec ou en retard anormal.
    const now = ctx.now();
    const jobs = await ctx.prisma.scheduledJob.findMany({
      where: {
        guildId: ctx.guildId,
        OR: [
          { status: 'failed', runAt: { gte: new Date(now.getTime() - 14 * DAY) } },
          { status: 'pending', runAt: { lt: new Date(now.getTime() - 15 * 60_000), gte: new Date(now.getTime() - 14 * DAY) } },
        ],
      },
      orderBy: { runAt: 'desc' }, take: 5, select: { id: true, type: true, status: true, lastError: true, runAt: true },
    });
    for (const j of jobs) {
      items.push({
        id: `job:${j.id}`, kind: 'system', level: j.status === 'failed' ? 'critical' : 'warning',
        title: j.status === 'failed' ? `Tâche planifiée en échec · ${j.type}` : `Tâche planifiée en retard · ${j.type}`,
        detail: (j.lastError ?? 'La tâche n’a pas été exécutée à l’heure prévue.').slice(0, 200), href: '/settings', at: j.runAt, unread: !seenAt || j.runAt > seenAt,
      });
    }
  }
  if (grants.has('sanction.view')) {
    const reports = await ctx.prisma.report.findMany({
      where: { guildId: ctx.guildId, status: 'open' },
      orderBy: { createdAt: 'desc' }, take: LIMIT, select: { id: true, number: true, reason: true, createdAt: true },
    });
    for (const r of reports) {
      items.push({
        id: `rep:${r.id}`, kind: 'report', level: 'warning', title: `Signalement n°${r.number} à examiner`,
        detail: r.reason.slice(0, 120), href: '/reports', at: r.createdAt, unread: !seenAt || r.createdAt > seenAt,
      });
    }
  }
  if (grants.has('ticket.read')) {
    const tickets = await ctx.prisma.ticket.findMany({
      where: { guildId: ctx.guildId, status: 'open', assigneeId: null },
      orderBy: { createdAt: 'desc' }, take: LIMIT, select: { id: true, number: true, subject: true, createdAt: true },
    });
    for (const t of tickets) {
      items.push({
        id: `tic:${t.id}`, kind: 'ticket', level: 'info', title: `Ticket #${t.number} sans responsable`,
        detail: t.subject ?? 'Sans sujet', href: `/tickets/${t.id}`, at: t.createdAt, unread: !seenAt || t.createdAt > seenAt,
      });
    }
  }
  items.sort((a, b) => b.at.getTime() - a.at.getTime());
  const top = items.slice(0, LIMIT);
  return { items: top, unread: top.filter((i) => i.unread).length, seenAt };
}

export async function markNotificationsSeen(ctx: ServiceContext, actor: Actor): Promise<void> {
  await ctx.prisma.user.updateMany({ where: { id: actor.discordUserId }, data: { notificationsSeenAt: ctx.now() } });
}
