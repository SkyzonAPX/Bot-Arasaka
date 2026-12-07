import type { AutomodRule, Prisma } from '@prisma/client';
import {
  AUTOMOD_CONFIG_SCHEMAS,
  automodActionSchema,
  automodRuleInputSchema,
  automodRulePatchSchema,
  type AutomodAction,
  type AutomodRuleType,
} from '@arasaka/shared';
import type { Actor } from '../actor';
import { compileUserRegex } from '../automod/safeRegex';
import { runDetector, type Hit, type MessageSample } from '../automod/detectors';
import type { ServiceContext } from '../context';
import { NotFoundError, ValidationError } from '../errors';
import { assertBotCanActOn } from '../guards/targetGuard';
import { audit, requirePermission } from './audit';
import { attachToCase, openCase } from './cases';
import { loadModuleConfig } from './config';
import { recordLog } from './logging';
import { resolveAccess } from './access';
import * as moderation from './moderation';
import type { Page } from './sanctions';

const AUTOMOD: Actor = { source: 'automod', discordUserId: 'automod' };

// ---------- règles ----------

function validateRuleConfig(type: AutomodRuleType, raw: unknown): Record<string, unknown> {
  const parsed = AUTOMOD_CONFIG_SCHEMAS[type].safeParse(raw ?? {});
  if (!parsed.success) {
    throw new ValidationError(`Paramètres invalides — ${parsed.error.issues.map((i) => `${i.path.join('.')} : ${i.message}`).join(' ; ')}`);
  }
  const config = parsed.data as Record<string, unknown>;
  if (type === 'blacklist') for (const pattern of (config.regex as string[]) ?? []) compileUserRegex(pattern);
  return config;
}

export async function listRules(ctx: ServiceContext, actor: Actor): Promise<AutomodRule[]> {
  await requirePermission(ctx, actor, 'automod.read');
  return ctx.prisma.automodRule.findMany({ where: { guildId: ctx.guildId }, orderBy: { createdAt: 'asc' } });
}

export async function createRule(ctx: ServiceContext, actor: Actor, input: unknown): Promise<AutomodRule> {
  await requirePermission(ctx, actor, 'automod.write');
  const parsed = automodRuleInputSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError(`Règle invalide — ${parsed.error.issues.map((i) => `${i.path.join('.')} : ${i.message}`).join(' ; ')}`);
  const v = parsed.data;
  const config = validateRuleConfig(v.type, v.config);
  const rule = await ctx.prisma.automodRule.create({
    data: {
      guildId: ctx.guildId, name: v.name, type: v.type, enabled: v.enabled, simulate: v.simulate,
      config: config as Prisma.InputJsonObject, actions: v.actions,
      exemptRoleIds: v.exemptRoleIds, exemptUserIds: v.exemptUserIds, exemptChannelIds: v.exemptChannelIds, createdBy: actor.discordUserId,
    },
  });
  await audit(ctx, { actor, action: 'automod.rule.create', after: { id: rule.id, name: rule.name, type: rule.type, enabled: rule.enabled, simulate: rule.simulate } });
  return rule;
}

export async function updateRule(ctx: ServiceContext, actor: Actor, id: string, patch: unknown): Promise<AutomodRule> {
  await requirePermission(ctx, actor, 'automod.write');
  const before = await ctx.prisma.automodRule.findFirst({ where: { id, guildId: ctx.guildId } });
  if (!before) throw new NotFoundError('Règle introuvable.');
  const parsed = automodRulePatchSchema.safeParse(patch);
  if (!parsed.success) throw new ValidationError(`Règle invalide — ${parsed.error.issues.map((i) => `${i.path.join('.')} : ${i.message}`).join(' ; ')}`);
  const v = parsed.data;
  const data: Prisma.AutomodRuleUpdateInput = {};
  if (v.name !== undefined) data.name = v.name;
  if (v.enabled !== undefined) data.enabled = v.enabled;
  if (v.simulate !== undefined) data.simulate = v.simulate;
  if (v.config !== undefined) data.config = validateRuleConfig(before.type as AutomodRuleType, v.config) as Prisma.InputJsonObject;
  if (v.actions !== undefined) data.actions = v.actions;
  if (v.exemptRoleIds !== undefined) data.exemptRoleIds = v.exemptRoleIds;
  if (v.exemptUserIds !== undefined) data.exemptUserIds = v.exemptUserIds;
  if (v.exemptChannelIds !== undefined) data.exemptChannelIds = v.exemptChannelIds;
  const after = await ctx.prisma.automodRule.update({ where: { id }, data });
  await audit(ctx, {
    actor, action: 'automod.rule.update',
    before: { enabled: before.enabled, simulate: before.simulate, config: before.config, actions: before.actions },
    after: { enabled: after.enabled, simulate: after.simulate, config: after.config, actions: after.actions },
    meta: { id },
  });
  return after;
}

export async function deleteRule(ctx: ServiceContext, actor: Actor, id: string): Promise<void> {
  await requirePermission(ctx, actor, 'automod.write');
  const res = await ctx.prisma.automodRule.deleteMany({ where: { id, guildId: ctx.guildId } });
  if (res.count === 0) throw new NotFoundError('Règle introuvable.');
  await audit(ctx, { actor, action: 'automod.rule.delete', meta: { id } });
}

export async function listHits(ctx: ServiceContext, actor: Actor, paging: { page: number; pageSize: number }, filter: { userId?: string; simulated?: boolean } = {}): Promise<Page<Prisma.AutomodHitGetPayload<object>>> {
  await requirePermission(ctx, actor, 'automod.read');
  const pageSize = Math.min(Math.max(paging.pageSize, 1), 100);
  const page = Math.max(paging.page, 0);
  const where: Prisma.AutomodHitWhereInput = { guildId: ctx.guildId };
  if (filter.userId) where.userId = filter.userId;
  if (filter.simulated !== undefined) where.simulated = filter.simulated;
  const [items, total] = await Promise.all([
    ctx.prisma.automodHit.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page * pageSize, take: pageSize }),
    ctx.prisma.automodHit.count({ where }),
  ]);
  return { items, total, page, pageSize };
}

/** Teste un contenu contre une règle existante (aucun effet, aucune écriture). */
export async function testRule(ctx: ServiceContext, actor: Actor, id: string, content: string): Promise<{ hit: Hit | null }> {
  await requirePermission(ctx, actor, 'automod.read');
  const rule = await ctx.prisma.automodRule.findFirst({ where: { id, guildId: ctx.guildId } });
  if (!rule) throw new NotFoundError('Règle introuvable.');
  const sample: MessageSample = { id: 'test', authorId: 'test', channelId: 'test', content: content.slice(0, 4000), at: ctx.now().getTime(), mentionCount: (content.match(/<@[!&]?\d+>/g) ?? []).length };
  return { hit: runDetector(rule.type as AutomodRuleType, sample, [], rule.config) };
}

// ---------- évaluation ----------

export interface IncomingMessage {
  messageId: string;
  channelId: string;
  authorId: string;
  content: string;
  mentionCount: number;
  authorRoleIds: readonly string[];
  accountCreatedAt?: Date | undefined;
  isBot?: boolean | undefined;
}

export interface AutomodOutcome {
  hits: { ruleId: string; ruleName: string; type: string; reason: string; simulated: boolean; actions: string[] }[];
}

const HISTORY_WINDOW_MS = 10 * 60 * 1000;
const HISTORY_MAX = 50;
const histories = new Map<string, MessageSample[]>();

/** Réinitialise l'historique en mémoire (tests). */
export function resetAutomodHistory(): void {
  histories.clear();
}

function remember(ctx: ServiceContext, sample: MessageSample): MessageSample[] {
  const key = `${ctx.guildId}:${sample.authorId}`;
  const list = (histories.get(key) ?? []).filter((m) => sample.at - m.at <= HISTORY_WINDOW_MS);
  const history = [...list];
  list.push(sample);
  histories.set(key, list.slice(-HISTORY_MAX));
  return history;
}

async function applyActions(ctx: ServiceContext, rule: AutomodRule, msg: IncomingMessage, hit: Hit): Promise<string[]> {
  const taken: string[] = [];
  const actions: AutomodAction[] = (rule.actions as unknown[]).map((a) => automodActionSchema.parse(a));
  const reason = `Automod « ${rule.name} » : ${hit.reason}`;
  let sanctionId: string | undefined;
  let canSanction = true;
  try {
    await assertBotCanActOn(ctx.gateway, msg.authorId);
  } catch {
    canSanction = false; // propriétaire, bot, ou rang supérieur au bot : jamais sanctionné automatiquement
  }
  if ((await resolveAccess(ctx, msg.authorId)).allowed) canSanction = false; // le staff n'est jamais sanctionné automatiquement

  for (const action of actions) {
    try {
      switch (action.type) {
        case 'delete':
          if (await ctx.gateway.deleteMessage(msg.channelId, msg.messageId, reason)) taken.push('delete');
          else taken.push('delete:déjà supprimé');
          break;
        case 'warn':
          if (!canSanction) { taken.push('warn:ignoré (cible protégée)'); break; }
          sanctionId = (await moderation.warn(ctx, AUTOMOD, { targetId: msg.authorId, reason })).sanction?.id ?? sanctionId;
          taken.push('warn');
          break;
        case 'timeout':
          if (!canSanction) { taken.push('timeout:ignoré (cible protégée)'); break; }
          sanctionId = (await moderation.timeout(ctx, AUTOMOD, { targetId: msg.authorId, durationMs: action.durationMs, reason })).sanction?.id ?? sanctionId;
          taken.push('timeout');
          break;
        case 'notify':
          await recordLog(ctx, { category: 'automatic', actorId: 'automod', targetId: msg.authorId, summary: `${reason} — <@${msg.authorId}> dans <#${msg.channelId}>` });
          taken.push('notify');
          break;
        case 'addToCase':
          if (sanctionId) {
            const open = await ctx.prisma.modCase.findFirst({ where: { guildId: ctx.guildId, targetId: msg.authorId, status: 'open' }, orderBy: { createdAt: 'desc' } });
            const modCase = open ?? (await openCase(ctx, AUTOMOD, { targetId: msg.authorId, title: 'Dossier automodération' }));
            await attachToCase(ctx, AUTOMOD, sanctionId, modCase.id);
            taken.push('addToCase');
          }
          break;
      }
    } catch (error) {
      ctx.logger.warn({ err: error, ruleId: rule.id, action: action.type }, 'action d’automodération en échec');
      taken.push(`${action.type}:échec`);
    }
  }
  return taken;
}

/** Évalue un message entrant contre les règles actives. Les règles en simulation journalisent sans agir. */
export async function evaluateMessage(ctx: ServiceContext, msg: IncomingMessage): Promise<AutomodOutcome> {
  const outcome: AutomodOutcome = { hits: [] };
  if (msg.isBot || !(await loadModuleConfig(ctx, 'automod')).enabled) return outcome;
  const rules = await ctx.prisma.automodRule.findMany({ where: { guildId: ctx.guildId, enabled: true } });
  if (rules.length === 0) return outcome;

  const now = ctx.now().getTime();
  const sample: MessageSample = {
    id: msg.messageId, authorId: msg.authorId, channelId: msg.channelId, content: msg.content, at: now,
    mentionCount: msg.mentionCount, accountCreatedAt: msg.accountCreatedAt?.getTime(),
  };
  const history = remember(ctx, sample);

  for (const rule of rules) {
    if (rule.exemptUserIds.includes(msg.authorId) || rule.exemptChannelIds.includes(msg.channelId) || msg.authorRoleIds.some((r) => rule.exemptRoleIds.includes(r))) continue;
    let hit: Hit | null;
    try {
      hit = runDetector(rule.type as AutomodRuleType, sample, history, rule.config);
    } catch (error) {
      ctx.logger.warn({ err: error, ruleId: rule.id }, 'règle d’automodération invalide ignorée');
      continue;
    }
    if (!hit) continue;
    const actions = rule.simulate ? [] : await applyActions(ctx, rule, msg, hit);
    await ctx.prisma.automodHit.create({
      data: {
        guildId: ctx.guildId, ruleId: rule.id, ruleName: rule.name, ruleType: rule.type, userId: msg.authorId, channelId: msg.channelId,
        messageId: msg.messageId, reason: hit.reason, simulated: rule.simulate, actionsTaken: actions, createdAt: ctx.now(),
      },
    });
    if (rule.simulate) {
      await recordLog(ctx, { category: 'automatic', actorId: 'automod', targetId: msg.authorId, summary: `[Simulation] « ${rule.name} » : ${hit.reason} — <@${msg.authorId}> dans <#${msg.channelId}>` });
    }
    outcome.hits.push({ ruleId: rule.id, ruleName: rule.name, type: rule.type, reason: hit.reason, simulated: rule.simulate, actions });
  }
  return outcome;
}
