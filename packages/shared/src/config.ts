import { z } from 'zod';

export const warnThresholdSchema = z.object({
  /** Nombre d'avertissements actifs qui déclenche l'action. */
  count: z.number().int().min(1).max(100),
  action: z.enum(['TIMEOUT', 'KICK', 'BAN']),
  /** Durée pour TIMEOUT (et BAN temporaire) en millisecondes. */
  durationMs: z.number().int().positive().optional(),
});
export type WarnThreshold = z.infer<typeof warnThresholdSchema>;

export const moderationConfigSchema = z.object({
  /** Expiration automatique des avertissements, en jours (null : jamais). */
  warnExpiryDays: z.number().int().min(1).max(3650).nullable().default(null),
  /** Nombre maximum d'avertissements actifs conservés par membre (informatif pour l'affichage). */
  maxWarnings: z.number().int().min(1).max(100).default(10),
  warnThresholds: z.array(warnThresholdSchema).max(20).default([]),
  defaultTimeoutMs: z.number().int().positive().default(60 * 60 * 1000),
  defaultTempBanMs: z.number().int().positive().default(7 * 24 * 60 * 60 * 1000),
  /** Limite de DM envoyés par modérateur et par heure. */
  dmPerHourPerModerator: z.number().int().min(1).max(200).default(20),
});
export type ModerationConfig = z.infer<typeof moderationConfigSchema>;

export const defaultModerationConfig: ModerationConfig = moderationConfigSchema.parse({});
