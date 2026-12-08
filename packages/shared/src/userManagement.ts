import { z } from 'zod';
import { AUDIT_ORIGINS } from './audit';
import { memberSearchFilterSchema } from './memberSearch';
import { TIMELINE_CATEGORIES } from './timeline';

const snowflake = z.string().regex(/^\d{5,25}$/, 'Identifiant Discord invalide');
const date = z.coerce.date();
const csv = (v: unknown) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : v);
const bool = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean());

/** Les filtres booléens arrivent en chaîne (« true ») depuis l'URL. */
export const memberListQuerySchema = memberSearchFilterSchema.extend({
  hasActiveTimeout: bool.optional(),
  hasNote: bool.optional(),
  hasVoice: bool.optional(),
  cursor: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  withTotal: bool.optional(),
});

export const tagsBodySchema = z.object({
  add: z.array(z.string().trim().min(1).max(32)).max(20).default([]),
  remove: z.array(z.string().trim().min(1).max(32)).max(20).default([]),
});
export const categoryBodySchema = z.object({ category: z.string().trim().max(40).nullable() });
export const trustBodySchema = z.object({ level: z.number().int().min(0).max(5), reason: z.string().trim().min(1).max(512) });
export const watchBodySchema = z.object({ status: z.enum(['none', 'watch', 'restricted']), reason: z.string().trim().min(1).max(512) });
export const replaceRolesBodySchema = z.object({ roleIds: z.array(snowflake).max(250), reason: z.string().trim().min(1).max(512) });
export const assignCaseBodySchema = z.object({ moderatorId: snowflake });

export const timelineQuerySchema = z.object({
  categories: z.preprocess(csv, z.array(z.enum(TIMELINE_CATEGORIES)).max(10)).optional(),
  from: date.optional(),
  to: date.optional(),
  search: z.string().trim().max(100).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const analyticsQuerySchema = z.object({
  from: date,
  to: date,
  compareFrom: date.optional(),
  compareTo: date.optional(),
});

export const beforeQuerySchema = z.object({ before: date.optional(), limit: z.coerce.number().int().min(1).max(100).default(50) });

/** Suppression des messages d'un membre sur une période (1 minute à 30 jours). `dryRun` : compte seulement. */
export const purgeMemberMessagesBodySchema = z.object({ durationMs: z.number().int().min(60_000).max(30 * 86_400_000), dryRun: z.boolean().optional() });

export const auditQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  actorId: z.string().trim().max(64).optional(),
  targetId: z.string().trim().max(64).optional(),
  action: z.string().trim().max(64).optional(),
  origin: z.enum(AUDIT_ORIGINS).optional(),
  outcome: z.enum(['success', 'denied', 'failed']).optional(),
  from: date.optional(),
  to: date.optional(),
  correlationId: z.string().trim().max(64).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export const auditExportQuerySchema = auditQuerySchema.omit({ cursor: true, limit: true }).extend({ format: z.enum(['csv', 'json']).default('csv') });

export const staffQuerySchema = z.object({
  period: z.enum(['today', 'week', 'month']).optional(),
  from: date.optional(),
  to: date.optional(),
  bucket: z.enum(['day', 'week']).default('day'),
  actorIds: z.preprocess(csv, z.array(z.string().max(64)).max(50)).optional(),
});

export const automationEventsQuerySchema = z.object({
  userId: z.string().max(64).optional(),
  ruleId: z.string().max(64).optional(),
  before: date.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
