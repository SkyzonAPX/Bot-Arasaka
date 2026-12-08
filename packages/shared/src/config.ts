import { z } from 'zod';
import { automationsConfigSchema } from './automations';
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
  /** Motifs prédéfinis proposés en autocomplétion sur le champ « motif » des commandes (25 au maximum, limite de Discord). */
  reasonPresets: z.array(z.string().trim().min(1).max(100)).max(25).default([]),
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
  /** Durée de conservation des journaux (jours). */
  retentionDays: z.number().int().min(1).max(3650).default(180),
  /** Durée de conservation du contenu des messages archivés (jours). */
  messageRetentionDays: z.number().int().min(1).max(365).default(30),
  /** Événements d'activité (messages, vocal, rôles, pseudonymes, arrivées) : jours. */
  activityRetentionDays: z.number().int().min(7).max(3650).default(90),
  /** Agrégats horaires de messages : jours. */
  aggregateRetentionDays: z.number().int().min(30).max(3650).default(730),
  /** Journal d'audit administratif et événements d'automatisation : jours. */
  auditRetentionDays: z.number().int().min(90).max(3650).default(730),
});
export type LoggingConfig = z.infer<typeof loggingConfigSchema>;
export const defaultLoggingConfig: LoggingConfig = loggingConfigSchema.parse({});

// ---------- bot ----------

export const botConfigSchema = z.object({
  /** Active l'affichage de la présence des membres (nécessite l'intent privilégié « Presence »). */
  enablePresence: z.boolean().default(true),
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

// ---------- sécurité / anti-raid ----------

const burst = (count: number, windowSec: number) =>
  z.object({ count: z.number().int().min(2).max(500).default(count), windowSec: z.number().int().min(5).max(3600).default(windowSec) });

export const securityConfigSchema = z.object({
  enabled: z.boolean().default(false),
  /** Salon recevant les alertes (sans salon : tableau de bord et journal seulement). */
  alertChannelId: snowflake.nullable().default(null),
  alertCooldownSec: z.number().int().min(10).max(86_400).default(300),
  joinBurst: burst(10, 30).default({ count: 10, windowSec: 30 }),
  leaveBurst: burst(10, 60).default({ count: 10, windowSec: 60 }),
  channelCreateBurst: burst(4, 60).default({ count: 4, windowSec: 60 }),
  roleCreateBurst: burst(4, 60).default({ count: 4, windowSec: 60 }),
  mentionWave: z.object({ minMentions: z.number().int().min(3).max(200).default(15) }).default({ minMentions: 15 }),
  newAccountMinAgeDays: z.number().int().min(1).max(365).default(3),
  /**
   * Actions automatiques : désactivées par défaut (alerte seulement).
   * Elles ne s'appliquent jamais au staff ni aux membres de rang protégé.
   */
  autoActions: z
    .object({
      joinBurstAction: z.enum(['none', 'kick', 'ban']).default('none'),
      newAccountAction: z.enum(['none', 'kick']).default('none'),
    })
    .default({ joinBurstAction: 'none', newAccountAction: 'none' }),
  /** Salons épargnés par le verrouillage d'urgence (ex. règlement, support). */
  lockdownExemptChannelIds: z.array(snowflake).max(100).default([]),
});
export type SecurityConfig = z.infer<typeof securityConfigSchema>;

export const PROTECTION_LEVELS = ['normal', 'enhanced', 'lockdown'] as const;
export type ProtectionLevel = (typeof PROTECTION_LEVELS)[number];

// ---------- tickets ----------

export const ticketsConfigSchema = z.object({
  enabled: z.boolean().default(false),
  /** Salon où le panneau d'ouverture est publié (informatif ; la publication est explicite). */
  panelChannelId: snowflake.nullable().default(null),
  /** Salon recevant l'annonce de fermeture (transcription disponible dans le tableau de bord). */
  logChannelId: snowflake.nullable().default(null),
  /** Plafond total de tickets ouverts par membre, toutes catégories confondues. */
  maxOpenTotalPerUser: z.number().int().min(1).max(20).default(3),
});
export type TicketsConfig = z.infer<typeof ticketsConfigSchema>;

// ---------- messages automatiques ----------

const autoMessage = z.object({
  enabled: z.boolean().default(false),
  channelId: snowflake.nullable().default(null),
  /** Variables : {user} (mention), {username}, {server}, {memberCount}. */
  message: z.string().max(1500).default(''),
  asEmbed: z.boolean().default(true),
});
export const messagesConfigSchema = z.object({
  enabled: z.boolean().default(true),
  welcome: autoMessage.default({ enabled: false, channelId: null, message: 'Bienvenue {user} sur {server} ! Nous sommes {memberCount}.', asEmbed: true }),
  leave: autoMessage.default({ enabled: false, channelId: null, message: '{username} a quitté {server}.', asEmbed: false }),
});
export type MessagesConfig = z.infer<typeof messagesConfigSchema>;

// ---------- apparence du tableau de bord ----------

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Couleur attendue au format #rrggbb');
const LOGO_DATA_URI = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
/** Le CSS personnalisé ne doit ni charger de ressource externe ni sortir de sa balise <style>. */
const FORBIDDEN_CSS = /@import|@charset|image-set\s*\(|\\|expression\s*\(|javascript:|behavior\s*:|-moz-binding|<\s*\/?\s*(style|script)/i;
export function isSafeCss(css: string): boolean {
  if (FORBIDDEN_CSS.test(css)) return false;
  for (const m of css.matchAll(/url\s*\(\s*(['"]?)\s*([^)'"]*)/gi)) if (!/^data:image\//i.test(m[2] ?? '')) return false;
  return true;
}
export const appearanceConfigSchema = z.object({
  brandName: z.string().trim().min(1).max(40).default('Arasaka'),
  tagline: z.string().trim().max(60).default('Console d’administration'),
  /** URL https ou image intégrée (data URI png/jpeg/webp/gif, 150 Ko max) ; null = logo par défaut. */
  logoUrl: z
    .string()
    .max(200_000)
    .refine((v) => /^https:\/\/[^\s]+$/.test(v) || LOGO_DATA_URI.test(v), 'Logo : URL https ou image png/jpeg/webp/gif')
    .nullable()
    .default(null),
  /** null = couleur d'origine du thème. */
  accentColor: hexColor.nullable().default(null),
  backgroundColor: hexColor.nullable().default(null),
  surfaceColor: hexColor.nullable().default(null),
  textColor: hexColor.nullable().default(null),
  customCss: z
    .string()
    .max(8000)
    .refine(isSafeCss, 'CSS refusé : @import, url() externe, image-set(), antislash, expression() et balises HTML sont interdits')
    .default(''),
});
export type AppearanceConfig = z.infer<typeof appearanceConfigSchema>;

/** Modules configurables. Chaque tâche ajoute son schéma ici. */
export const MODULE_SCHEMAS = {
  moderation: moderationConfigSchema,
  logging: loggingConfigSchema,
  bot: botConfigSchema,
  roles: rolesConfigSchema,
  automod: automodConfigSchema,
  security: securityConfigSchema,
  tickets: ticketsConfigSchema,
  messages: messagesConfigSchema,
  automations: automationsConfigSchema,
  appearance: appearanceConfigSchema,
} as const;
export type ModuleName = keyof typeof MODULE_SCHEMAS;
export const MODULE_NAMES = Object.keys(MODULE_SCHEMAS) as ModuleName[];
