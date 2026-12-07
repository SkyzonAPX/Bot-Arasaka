import { z } from 'zod';

const snowflake = z.string().regex(/^\d{5,25}$/, 'Identifiant Discord invalide');
/** L'embed est validé en profondeur côté service (limites Discord, https uniquement). */
const embed = z.record(z.string(), z.unknown());

export const messageSendBodySchema = z.object({ channelId: snowflake, content: z.string().max(2000).nullable().optional(), embed: embed.nullable().optional() });
export const messageEditBodySchema = messageSendBodySchema.extend({ messageId: snowflake });
export const scheduledCreateBodySchema = messageSendBodySchema.extend({ runAt: z.coerce.date() });
export const scheduledPatchBodySchema = z.object({
  channelId: snowflake.optional(), content: z.string().max(2000).nullable().optional(), embed: embed.nullable().optional(),
  runAt: z.coerce.date().optional(), enabled: z.boolean().optional(),
});
export const templateBodySchema = z.object({ name: z.string().trim().min(1).max(60), embed });

export const rolePanelCreateBodySchema = z.object({
  channelId: snowflake,
  mode: z.enum(['buttons', 'menu']),
  title: z.string().max(100).optional(),
  roles: z.array(z.object({ roleId: snowflake, label: z.string().max(80) })).min(1).max(25),
});
export const pollCreateBodySchema = z.object({
  channelId: snowflake,
  question: z.string().max(200),
  options: z.array(z.string().max(80)).min(2).max(10),
  durationMs: z.number().int().min(60_000).max(30 * 86_400_000).optional(),
});
