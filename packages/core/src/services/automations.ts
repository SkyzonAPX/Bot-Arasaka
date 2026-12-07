import type { Sanction } from '@prisma/client';
import type { AutomationRuleId } from '@arasaka/shared';
import { SYSTEM_ACTOR } from '../actor';
import type { ServiceContext } from '../context';
import { audit } from './audit';
import { loadModuleConfig } from './config';

/*
 * Automatisations configurables. Principes :
 *  - désactivées par défaut, simulation activée par défaut ;
 *  - n'agissent que par alerte ou annotation (dossier) : JAMAIS de sanction ;
 *  - chaque exécution est journalisée (AutomationEvent + audit) ;
 *  - une règle en échec n'empêche ni l'action d'origine ni les autres règles.
 */

export type AutomationOutcome = 'executed' | 'simulated' | 'skipped' | 'failed';
type Cfg = Awaited<ReturnType<typeof loadModuleConfig<'automations'>>>;

export type AutomationEventInput =
  | { type: 'sanction'; sanction: Pick<Sanction, 'id' | 'type' | 'targetId' | 'caseId' | 'caseNumber'> }
  | { type: 'join'; member: { id: string; username: string; accountCreatedAt: Date; isBot?: boolean | undefined } }
  | { type: 'burst'; userId: string; count: number };

const DAY = 86_400_000;
const BURST_COOLDOWN_MS = 10 * 60_000;

interface Plan {
  userId: string;
  /** Texte décrivant l'effet (utilisé tel quel en simulation). */
  effect: string;
  /** Période de déduplication : une seule exécution par membre et par période. */
  dedupeMs: number;
  run: () => Promise<void>;
}

async function alert(ctx: ServiceContext, cfg: Cfg, ruleId: AutomationRuleId, userId: string, summary: string): Promise<void> {
  await ctx.prisma.securityEvent.create({ data: { guildId: ctx.guildId, kind: `automation.${ruleId}`, level: 'info', summary, data: { userId }, createdAt: ctx.now() } });
  if (cfg.alertChannelId) {
    await ctx.gateway.sendMessage(cfg.alertChannelId, { embeds: [{ title: 'Automatisation', description: summary, color: 0xc8102e, timestamp: ctx.now().toISOString() }] });
  }
}

async function plan(ctx: ServiceContext, cfg: Cfg, ruleId: AutomationRuleId, event: AutomationEventInput): Promise<Plan | null> {
  const now = ctx.now();
  const g = ctx.guildId;
  if (ruleId === 'sanctionThresholdAlert' && event.type === 'sanction') {
    const { threshold, windowDays } = cfg.rules.sanctionThresholdAlert.params;
    const n = await ctx.prisma.sanction.count({ where: { guildId: g, targetId: event.sanction.targetId, createdAt: { gte: new Date(now.getTime() - windowDays * DAY) } } });
    if (n < threshold) return null;
    return { userId: event.sanction.targetId, dedupeMs: windowDays * DAY, effect: `Alerte : <@${event.sanction.targetId}> a ${n} sanctions en ${windowDays} jours.`, run: () => alert(ctx, cfg, ruleId, event.sanction.targetId, `<@${event.sanction.targetId}> a ${n} sanctions en ${windowDays} jours (seuil : ${threshold}).`) };
  }
  if (ruleId === 'repeatBehaviorAlert' && event.type === 'sanction') {
    const { occurrences, windowDays } = cfg.rules.repeatBehaviorAlert.params;
    const n = await ctx.prisma.sanction.count({ where: { guildId: g, targetId: event.sanction.targetId, type: event.sanction.type, createdAt: { gte: new Date(now.getTime() - windowDays * DAY) } } });
    if (n < occurrences) return null;
    return { userId: event.sanction.targetId, dedupeMs: windowDays * DAY, effect: `Alerte : <@${event.sanction.targetId}> a reçu ${n} fois « ${event.sanction.type} » en ${windowDays} jours.`, run: () => alert(ctx, cfg, ruleId, event.sanction.targetId, `<@${event.sanction.targetId}> a reçu ${n} fois « ${event.sanction.type} » en ${windowDays} jours.`) };
  }
  if (ruleId === 'firstSanctionCase' && event.type === 'sanction') {
    if (event.sanction.caseId) return null;
    const total = await ctx.prisma.sanction.count({ where: { guildId: g, targetId: event.sanction.targetId } });
    if (total !== 1) return null;
    return {
      userId: event.sanction.targetId, dedupeMs: 3650 * DAY,
      effect: `Ouverture d’un dossier pour <@${event.sanction.targetId}> (première sanction, cas #${event.sanction.caseNumber}).`,
      run: async () => {
        const c = await ctx.prisma.modCase.create({ data: { guildId: g, targetId: event.sanction.targetId, title: 'Dossier ouvert automatiquement (première sanction)', openedBy: 'system', createdAt: now } });
        await ctx.prisma.sanction.update({ where: { id: event.sanction.id }, data: { caseId: c.id } });
        await audit(ctx, { actor: SYSTEM_ACTOR, action: 'case.open', targetId: event.sanction.targetId, meta: { caseId: c.id, automatic: true } });
      },
    };
  }
  if (ruleId === 'joinNotification' && event.type === 'join') {
    const { maxAccountAgeDays } = cfg.rules.joinNotification.params;
    if (event.member.isBot) return null;
    const ageDays = (now.getTime() - event.member.accountCreatedAt.getTime()) / DAY;
    if (ageDays >= maxAccountAgeDays) return null;
    const txt = `<@${event.member.id}> (${event.member.username}) vient de rejoindre avec un compte créé il y a ${Math.max(0, Math.floor(ageDays))} jour(s).`;
    return { userId: event.member.id, dedupeMs: DAY, effect: txt, run: () => alert(ctx, cfg, ruleId, event.member.id, txt) };
  }
  if (ruleId === 'spamAlert' && event.type === 'burst') {
    const { messages, windowSeconds } = cfg.rules.spamAlert.params;
    if (event.count < messages) return null;
    const txt = `<@${event.userId}> a envoyé ${event.count} messages en ${windowSeconds} s.`;
    return { userId: event.userId, dedupeMs: BURST_COOLDOWN_MS, effect: txt, run: () => alert(ctx, cfg, ruleId, event.userId, txt) };
  }
  return null;
}

/** Exécute une règle pour un événement. Ne lève jamais d'erreur. */
export async function runAutomation(ctx: ServiceContext, ruleId: AutomationRuleId, event: AutomationEventInput): Promise<AutomationOutcome> {
  try {
    const cfg = await loadModuleConfig(ctx, 'automations');
    const rule = cfg.rules[ruleId];
    if (!cfg.enabled || !rule.enabled) return 'skipped';
    const p = await plan(ctx, cfg, ruleId, event);
    if (!p) return 'skipped';
    const recent = await ctx.prisma.automationEvent.findFirst({
      where: { guildId: ctx.guildId, ruleId, userId: p.userId, outcome: { in: ['executed', 'simulated'] }, at: { gte: new Date(ctx.now().getTime() - p.dedupeMs) } },
      select: { id: true },
    });
    if (recent) return 'skipped';
    let outcome: AutomationOutcome = rule.simulate ? 'simulated' : 'executed';
    let detail: Record<string, unknown> = { effect: p.effect };
    if (!rule.simulate) {
      try {
        await p.run();
      } catch (e) {
        outcome = 'failed';
        detail = { effect: p.effect, error: e instanceof Error ? e.message : 'erreur inconnue' };
        ctx.logger.warn({ err: e, ruleId }, 'automatisation en échec');
      }
    }
    await ctx.prisma.automationEvent.create({ data: { guildId: ctx.guildId, ruleId, userId: p.userId, simulated: rule.simulate, outcome, detail: detail as never, at: ctx.now() } });
    await audit(ctx, { actor: SYSTEM_ACTOR, action: 'automation.run', targetId: p.userId, outcome: outcome === 'failed' ? 'failed' : 'success', meta: { ruleId, outcome, simulated: rule.simulate } });
    return outcome;
  } catch (e) {
    ctx.logger.warn({ err: e, ruleId }, 'automatisation ignorée');
    return 'failed';
  }
}

const RULES_FOR: Record<AutomationEventInput['type'], AutomationRuleId[]> = {
  sanction: ['firstSanctionCase', 'sanctionThresholdAlert', 'repeatBehaviorAlert'],
  join: ['joinNotification'],
  burst: ['spamAlert'],
};

async function dispatch(ctx: ServiceContext, event: AutomationEventInput): Promise<void> {
  for (const ruleId of RULES_FOR[event.type]) await runAutomation(ctx, ruleId, event);
}

/** Seules les sanctions visant un membre comptent : ni rôles, pseudonymes, levées de ban, ni purge de salon. */
const AUTOMATED_TYPES = new Set(['WARN', 'TIMEOUT', 'KICK', 'BAN', 'SOFTBAN']);
export const onSanctionCreated = async (ctx: ServiceContext, sanction: Sanction): Promise<void> => {
  if (!AUTOMATED_TYPES.has(sanction.type)) return;
  await dispatch(ctx, { type: 'sanction', sanction });
};
export const onMemberJoined = (ctx: ServiceContext, member: { id: string; username: string; accountCreatedAt: Date; isBot?: boolean | undefined }) => dispatch(ctx, { type: 'join', member });
/** Évalue la rafale sur la fenêtre configurée (`spamAlert.windowSeconds`) à partir des horodatages récents du membre (ms). */
export async function onMessageTimes(ctx: ServiceContext, userId: string, times: number[], nowMs: number): Promise<void> {
  const cfg = await loadModuleConfig(ctx, 'automations');
  const r = cfg.rules.spamAlert;
  if (!cfg.enabled || !r.enabled) return;
  const count = times.filter((t) => nowMs - t < r.params.windowSeconds * 1000).length;
  if (count >= r.params.messages) await onMessageBurst(ctx, userId, count);
}
export const onMessageBurst = (ctx: ServiceContext, userId: string, count: number) => dispatch(ctx, { type: 'burst', userId, count });
