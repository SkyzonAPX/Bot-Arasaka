import type { Actor } from '../actor';
import { SYSTEM_ACTOR } from '../actor';
import type { EmbedPayload } from '../ports/discordGateway';
import type { ServiceContext } from '../context';
import { ValidationError } from '../errors';
import { audit, requirePermission } from './audit';
import { communityAnalytics, changePct } from './communityAnalytics';
import { loadModuleConfig } from './config';
import { moderationInsights } from './moderationInsights';

const DAY = 86_400_000;
const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

function trend(cur: number, prev: number): string {
  const pct = changePct(cur, prev);
  return pct === null ? '' : ` (${pct > 0 ? '+' : ''}${pct} % vs semaine précédente)`;
}

/** Dernier instant (jour de semaine + heure UTC) échu avant `now`. */
export function lastDueMoment(now: Date, weekday: number, hourUtc: number): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() - weekday + 7) % 7));
  if (d > now) d.setUTCDate(d.getUTCDate() - 7);
  return d;
}

/** Construit l'embed du rapport des 7 derniers jours à partir des mêmes services que le tableau de bord. */
export async function buildWeeklyReport(ctx: ServiceContext): Promise<EmbedPayload> {
  const to = ctx.now();
  const [stats, mod] = await Promise.all([
    communityAnalytics(ctx, SYSTEM_ACTOR, { from: new Date(to.getTime() - 7 * DAY), to }),
    moderationInsights(ctx, SYSTEM_ACTOR, { days: 7, limit: 3 }),
  ]);
  const c = stats.current;
  const p = stats.previous;
  const fields: NonNullable<EmbedPayload['fields']> = [
    { name: 'Activité', value: `${c.messages} messages${trend(c.messages, p.messages)}\n${c.activeMembers} membres actifs${trend(c.activeMembers, p.activeMembers)}`, inline: true },
    { name: 'Communauté', value: `+${c.joins} arrivées · −${c.leaves} départs\n${c.voiceHours} h de vocal`, inline: true },
    { name: 'Modération', value: `${mod.totals.incidents} incident(s)${trend(mod.trend.current, mod.trend.previous)}\n${mod.totals.repeatOffenders} récidiviste(s)`, inline: true },
  ];
  if (stats.peak) fields.push({ name: 'Pic d’activité', value: `${WEEKDAYS[stats.peak.weekday]} vers ${stats.peak.hour} h UTC` });
  if (mod.offenders.length > 0) fields.push({ name: 'À surveiller', value: mod.offenders.map((o) => `<@${o.userId}> : ${o.incidents} incidents (risque ${o.score}/100)`).join('\n').slice(0, 1000) });
  return { title: 'Rapport hebdomadaire', description: 'Synthèse des 7 derniers jours. Compteurs agrégés, sans contenu de message.', color: 0xc8102e, timestamp: to.toISOString(), fields };
}

async function send(ctx: ServiceContext, actor: Actor, channelId: string, manual: boolean): Promise<void> {
  const embed = await buildWeeklyReport(ctx);
  await ctx.gateway.sendMessage(channelId, { embeds: [embed] });
  await audit(ctx, { actor, action: 'report.weekly', meta: { channelId, manual } });
}

/** Envoi à la demande (permission audit.settings, comme la configuration du rapport). */
export async function sendWeeklyReportNow(ctx: ServiceContext, actor: Actor): Promise<void> {
  await requirePermission(ctx, actor, 'audit.settings');
  const cfg = await loadModuleConfig(ctx, 'automations');
  if (!cfg.weeklyReport.channelId) throw new ValidationError('Choisissez d’abord un salon pour le rapport.');
  await send(ctx, actor, cfg.weeklyReport.channelId, true);
}

/**
 * Appelée toutes les heures : envoie le rapport s'il est activé et que l'échéance de la semaine est passée sans envoi.
 * L'historique d'envoi est lu dans le journal d'audit (aucun état supplémentaire). Ne lève jamais d'erreur.
 */
export async function maybeSendWeeklyReport(ctx: ServiceContext): Promise<boolean> {
  try {
    const { weeklyReport: r } = await loadModuleConfig(ctx, 'automations');
    if (!r.enabled || !r.channelId) return false;
    const due = lastDueMoment(ctx.now(), r.weekday, r.hourUtc);
    const last = await ctx.prisma.auditLog.findFirst({ where: { guildId: ctx.guildId, action: 'report.weekly', outcome: 'success', createdAt: { gte: due } }, select: { id: true } });
    if (last) return false;
    await send(ctx, SYSTEM_ACTOR, r.channelId, false);
    return true;
  } catch (e) {
    ctx.logger.warn({ err: e }, 'rapport hebdomadaire non envoyé');
    return false;
  }
}
