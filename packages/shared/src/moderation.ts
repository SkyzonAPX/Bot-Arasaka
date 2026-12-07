import { z } from 'zod';

const snowflake = z.string().regex(/^\d{5,25}$|^[A-Za-z0-9_-]{1,40}$/, 'Identifiant invalide');
const reason = z.string().trim().min(1).max(512);
const duration = z.number().int().positive().max(365 * 86_400_000);

export const warnBodySchema = z.object({ reason });
export const timeoutBodySchema = z.object({ durationMs: duration, reason: reason.optional() });
export const untimeoutBodySchema = z.object({ reason: reason.optional() });
export const kickBodySchema = z.object({ reason });
export const banBodySchema = z.object({
  reason,
  durationMs: duration.optional(),
  deleteMessageSeconds: z.number().int().min(0).max(604_800).optional(),
});
export const unbanBodySchema = z.object({ reason: reason.optional() });
export const roleBodySchema = z.object({
  roleId: snowflake,
  mode: z.enum(['add', 'remove']),
  durationMs: duration.optional(),
  reason: reason.optional(),
});
export const nicknameBodySchema = z.object({ nickname: z.string().max(32).nullable(), reason: reason.optional() });
export const dmBodySchema = z.object({ content: z.string().trim().min(1).max(2000) });
export const noteBodySchema = z.object({ content: z.string().trim().min(1).max(2000) });

export const bulkPrepareBodySchema = z.object({
  action: z.enum(['warn', 'timeout', 'kick', 'ban', 'role.add', 'role.remove', 'tag.add', 'tag.remove', 'note.add']),
  targetIds: z.array(snowflake).min(1).max(25),
  params: z
    .object({ reason: reason.optional(), durationMs: duration.optional(), roleId: snowflake.optional(), tag: z.string().trim().min(1).max(32).optional(), content: z.string().trim().min(1).max(2000).optional() })
    .default({}),
});
export const bulkExecuteBodySchema = z.object({ token: z.string().min(10).max(200) });

export const sanctionQuerySchema = z.object({
  targetId: z.string().optional(),
  target: z.string().max(100).optional(),
  moderatorId: z.string().optional(),
  type: z
    .enum(['WARN', 'TIMEOUT', 'KICK', 'BAN', 'UNBAN', 'SOFTBAN', 'PURGE', 'LOCK', 'UNLOCK', 'SLOWMODE', 'NICKNAME', 'ROLE', 'VOICE_DISCONNECT', 'CUSTOM'])
    .optional(),
  status: z.enum(['ACTIVE', 'EXPIRED', 'REVERTED', 'DONE']).optional(),
  reason: z.string().max(100).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(0).default(0),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export const revertBodySchema = z.object({ reason: reason.optional() });

export const memberQuerySchema = z.object({
  query: z.string().max(100).optional(),
  roleId: z.string().optional(),
  status: z.enum(['present', 'left']).optional(),
  sort: z.enum(['joined_desc', 'joined_asc', 'name']).optional(),
  page: z.coerce.number().int().min(0).default(0),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const caseBodySchema = z.object({ targetId: snowflake, title: z.string().trim().max(120).optional() });

import { LOG_CATEGORIES, MODULE_NAMES } from './config';

export const logQuerySchema = z.object({
  category: z.enum(LOG_CATEGORIES).optional(),
  actorId: z.string().max(40).optional(),
  targetId: z.string().max(40).optional(),
  q: z.string().max(100).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(0).default(0),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
export const logExportQuerySchema = logQuerySchema.omit({ page: true, pageSize: true }).extend({ format: z.enum(['csv', 'json']).default('csv') });
export const moduleParamSchema = z.enum(MODULE_NAMES as [string, ...string[]]);

export const roleCreateBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  color: z.number().int().min(0).max(0xffffff).optional(),
  hoist: z.boolean().optional(),
  mentionable: z.boolean().optional(),
  permissions: z.array(z.string().max(40)).max(60).optional(),
});
export const roleEditBodySchema = roleCreateBodySchema.partial();
export const slowmodeBodySchema = z.object({ seconds: z.number().int().min(0).max(21600) });
export const channelActionBodySchema = z.object({ reason: reason.optional() });
