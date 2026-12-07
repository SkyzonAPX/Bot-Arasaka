import { z } from 'zod';
import { automodConfigSchema } from './automod';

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

// ---------- journalisation ----------

export const LOG_CATEGORIES = [
  'member_join',
  'member_leave',
  'ban',
  'unban',
  'timeout',
  'warn',
  'nickname',
  'member_roles',
  'message_delete',
  'message_edit',
  'channel',
  'server_role',
  'permissions',
  'moderator_action',
  'anti_raid',
  'automatic',
  'voice',
] as const;
export type LogCategory = (typeof LOG_CATEGORIES)[number];

export const LOG_CATEGORY_LABELS: Record<LogCategory, string> = {
  member_join: 'Arrivées',
  member_leave: 'Départs',
  ban: 'Bannissements',
  unban: 'Débannissements',
  timeout: 'Exclusions temporaires',
  warn: 'Avertissements',
  nickname: 'Pseudonymes',
  member_roles: 'Rôles des membres',
  message_delete: 'Messages supprimés',
  message_edit: 'Messages modifiés',
  channel: 'Salons',
  server_role: 'Rôles du serveur',
  permissions: 'Permissions',
  moderator_action: 'Actions des modérateurs',
  anti_raid: 'Anti-raid',
  automatic: 'Actions automatiques',
  voice: 'Vocal',
};

const snowflake = z.string().regex(/^\d{5,25}$/, 'Identifiant Discord invalide');

export const loggingConfigSchema = z.object({
  enabled: z.boolean().default(true),
  /** Conserve le contenu des messages supprimés / modifiés (désactivé par défaut : donnée sensible). */
  logMessages: z.boolean().default(false),
  /** Salon de destination par catégorie ; sans salon, la catégorie n'est enregistrée qu'en base. */
  channels: z.partialRecord(z.enum(LOG_CATEGORIES), snowflake).default({}),
  ignoredChannelIds: z.array(snowflake).max(200).default([]),
  retentionDays: z.number().int().min(1).max(3650).default(90),
});
export type LoggingConfig = z.infer<typeof loggingConfigSchema>;
export const defaultLoggingConfig: LoggingConfig = loggingConfigSchema.parse({});

// ---------- bot ----------

export const botConfigSchema = z.object({
  /** Active l'affichage de la présence des membres (nécessite l'intent privilégié « Presence »). */
  enablePresence: z.boolean().default(false),
});
export type BotConfig = z.infer<typeof botConfigSchema>;
export const defaultBotConfig: BotConfig = botConfigSchema.parse({});

// ---------- rôles ----------

export const rolesConfigSchema = z.object({
  enabled: z.boolean().default(true),
  /** Rôles donnés à chaque arrivée. */
  joinRoleIds: z.array(snowflake).max(10).default([]),
  /** Retire les rôles d'arrivée après ce délai (ms) ; absent : jamais. */
  joinRoleRemoveAfterMs: z.number().int().min(60_000).max(365 * 86_400_000).nullable().default(null),
  /** Rôle donné à l'arrivée seulement si le compte a au moins cet âge. */
  conditionalRoles: z.array(z.object({ roleId: snowflake, minAccountAgeDays: z.number().int().min(1).max(3650) })).max(10).default([]),
});
export type RolesConfig = z.infer<typeof rolesConfigSchema>;

/** Modules configurables. Chaque tâche ajoute son schéma ici. */
export const MODULE_SCHEMAS = {
  moderation: moderationConfigSchema,
  logging: loggingConfigSchema,
  bot: botConfigSchema,
  roles: rolesConfigSchema,
  automod: automodConfigSchema,
} as const;
export type ModuleName = keyof typeof MODULE_SCHEMAS;
export const MODULE_NAMES = Object.keys(MODULE_SCHEMAS) as ModuleName[];
