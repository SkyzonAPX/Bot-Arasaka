import type { Poll } from '@prisma/client';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { NotFoundError, ValidationError } from '../errors';
import { audit, requirePermission } from './audit';
import { cancelScheduled, schedule, type JobRegistry } from './scheduler';

export const pollButtonId = (pollId: string, index: number) => `poll:${pollId}:${index}`;
const MIN_DURATION_MS = 60_000;
const MAX_DURATION_MS = 30 * 86_400_000;

export interface PollResult {
  options: { label: string; votes: number }[];
  total: number;
}

async function tally(ctx: ServiceContext, poll: Poll): Promise<PollResult> {
  const labels = poll.options as string[];
  const grouped = await ctx.prisma.pollVote.groupBy({ by: ['option'], where: { pollId: poll.id }, _count: { _all: true } });
  const options = labels.map((label, i) => ({ label, votes: grouped.find((g) => g.option === i)?._count._all ?? 0 }));
  return { options, total: options.reduce((n, o) => n + o.votes, 0) };
}

function resultEmbed(poll: Poll, result: PollResult, closed: boolean) {
  const bar = (v: number) => '█'.repeat(result.total ? Math.round((v / result.total) * 10) : 0).padEnd(10, '░');
  const lines = result.options.map((o) => `${bar(o.votes)} **${o.label}** — ${o.votes} vote${o.votes > 1 ? 's' : ''}`);
  return {
    title: `${closed ? '🔒 ' : ''}${poll.question}`,
    description: closed ? lines.join('\n') : 'Votez avec les boutons. Vous pouvez modifier votre vote tant que le sondage est ouvert.',
    color: 0xc8102e,
    ...(poll.closesAt && !closed ? { footer: { text: `Se termine le ${poll.closesAt.toISOString().slice(0, 16).replace('T', ' ')} UTC` } } : {}),
  };
}

export async function createPoll(
  ctx: ServiceContext, actor: Actor,
  input: { channelId: string; question: string; options: string[]; durationMs?: number | undefined },
): Promise<Poll> {
  await requirePermission(ctx, actor, 'messages.manage', { targetId: input.channelId });
  const question = input.question.trim();
  if (!question || question.length > 200) throw new ValidationError('La question doit faire de 1 à 200 caractères.');
  const options = input.options.map((o) => o.trim());
  if (options.length < 2 || options.length > 10) throw new ValidationError('Un sondage propose de 2 à 10 options.');
  if (options.some((o) => !o || o.length > 80)) throw new ValidationError('Chaque option doit faire de 1 à 80 caractères.');
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) throw new ValidationError('Les options doivent être distinctes.');
  if (input.durationMs !== undefined && (input.durationMs < MIN_DURATION_MS || input.durationMs > MAX_DURATION_MS)) {
    throw new ValidationError('La durée doit être comprise entre 1 minute et 30 jours.');
  }
  const closesAt = input.durationMs ? new Date(ctx.now().getTime() + input.durationMs) : null;
  const poll = await ctx.prisma.poll.create({
    data: { guildId: ctx.guildId, channelId: input.channelId, question, options: options, closesAt, createdBy: actor.discordUserId },
  });
  try {
    const rows = [];
    for (let i = 0; i < options.length; i += 5) {
      rows.push({ type: 1, components: options.slice(i, i + 5).map((label, j) => ({ type: 2, style: 2, label, custom_id: pollButtonId(poll.id, i + j) })) });
    }
    const sent = await ctx.gateway.sendMessage(input.channelId, { embeds: [resultEmbed(poll, { options: options.map((label) => ({ label, votes: 0 })), total: 0 }, false)], components: rows });
    const updated = await ctx.prisma.poll.update({ where: { id: poll.id }, data: { messageId: sent.id } });
    if (closesAt) await schedule(ctx, { type: 'poll.close', runAt: closesAt, payload: { id: poll.id }, dedupeKey: `poll:${poll.id}` });
    await audit(ctx, { actor, action: 'poll.create', targetId: input.channelId, meta: { id: poll.id } });
    return updated;
  } catch (error) {
    await ctx.prisma.poll.delete({ where: { id: poll.id } });
    throw error;
  }
}

/** Un vote par membre ; revoter remplace le précédent. */
export async function vote(ctx: ServiceContext, pollId: string, userId: string, option: number): Promise<{ message: string }> {
  const poll = await ctx.prisma.poll.findFirst({ where: { id: pollId, guildId: ctx.guildId } });
  if (!poll) throw new ValidationError('Ce sondage n’existe plus.');
  if (poll.status !== 'open' || (poll.closesAt && poll.closesAt.getTime() <= ctx.now().getTime())) throw new ValidationError('Ce sondage est terminé.');
  const labels = poll.options as string[];
  if (!Number.isInteger(option) || option < 0 || option >= labels.length) throw new ValidationError('Option inconnue.');
  const previous = await ctx.prisma.pollVote.findUnique({ where: { pollId_userId: { pollId, userId } } });
  await ctx.prisma.pollVote.upsert({
    where: { pollId_userId: { pollId, userId } },
    create: { pollId, userId, option, votedAt: ctx.now() },
    update: { option, votedAt: ctx.now() },
  });
  return { message: previous ? `Vote modifié : « ${labels[option]} ».` : `Vote enregistré : « ${labels[option]} ».` };
}

export async function closePollById(ctx: ServiceContext, pollId: string): Promise<PollResult | null> {
  const claimed = await ctx.prisma.poll.updateMany({ where: { id: pollId, guildId: ctx.guildId, status: 'open' }, data: { status: 'closed', closedAt: ctx.now() } });
  if (claimed.count === 0) return null;
  const poll = await ctx.prisma.poll.findUniqueOrThrow({ where: { id: pollId } });
  const result = await tally(ctx, poll);
  if (poll.messageId) {
    await ctx.gateway
      .editMessage(poll.channelId, poll.messageId, { embeds: [resultEmbed(poll, result, true)], components: [] })
      .catch((error: unknown) => ctx.logger.warn({ err: error, pollId }, 'message du sondage non mis à jour'));
  }
  return result;
}

export async function closePoll(ctx: ServiceContext, actor: Actor, pollId: string): Promise<PollResult> {
  await requirePermission(ctx, actor, 'messages.manage');
  const poll = await ctx.prisma.poll.findFirst({ where: { id: pollId, guildId: ctx.guildId } });
  if (!poll) throw new NotFoundError('Sondage introuvable.');
  if (poll.status === 'closed') throw new ValidationError('Ce sondage est déjà clos.');
  await cancelScheduled(ctx, `poll:${pollId}`);
  const result = await closePollById(ctx, pollId);
  await audit(ctx, { actor, action: 'poll.close', targetId: poll.channelId, meta: { id: pollId } });
  return result ?? (await tally(ctx, poll));
}

export async function listPolls(ctx: ServiceContext, actor: Actor): Promise<(Poll & { result: PollResult })[]> {
  await requirePermission(ctx, actor, 'messages.manage');
  const polls = await ctx.prisma.poll.findMany({ where: { guildId: ctx.guildId }, orderBy: { createdAt: 'desc' }, take: 50 });
  return Promise.all(polls.map(async (p) => ({ ...p, result: await tally(ctx, p) })));
}

export function registerPollJobs(registry: JobRegistry): void {
  registry.register('poll.close', async (ctx, payload) => {
    await closePollById(ctx, (payload as { id: string }).id);
  });
}
