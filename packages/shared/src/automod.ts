import { z } from 'zod';

export const AUTOMOD_RULE_TYPES = ['spam', 'repeat', 'mentions', 'links', 'invites', 'blacklist', 'flood', 'length', 'charRepeat', 'newAccount'] as const;
export type AutomodRuleType = (typeof AUTOMOD_RULE_TYPES)[number];

export const AUTOMOD_RULE_LABELS: Record<AutomodRuleType, string> = {
  spam: 'Spam (trop de messages)',
  repeat: 'Messages répétés',
  mentions: 'Mentions excessives',
  links: 'Liens non autorisés',
  invites: 'Invitations Discord',
  blacklist: 'Mots interdits',
  flood: 'Flood (trop de lignes)',
  length: 'Message trop long',
  charRepeat: 'Caractères répétés',
  newAccount: 'Compte trop récent',
};

export const AUTOMOD_CONFIG_SCHEMAS = {
  spam: z.object({ maxMessages: z.number().int().min(2).max(50).default(6), windowSec: z.number().int().min(1).max(300).default(8) }),
  repeat: z.object({ maxDuplicates: z.number().int().min(2).max(20).default(3), windowSec: z.number().int().min(5).max(600).default(60) }),
  mentions: z.object({ maxMentions: z.number().int().min(1).max(50).default(5) }),
  links: z.object({ allowDomains: z.array(z.string().trim().toLowerCase().min(3).max(100)).max(100).default([]) }),
  invites: z.object({ allowCodes: z.array(z.string().trim().min(2).max(40)).max(50).default([]) }),
  blacklist: z.object({
    words: z.array(z.string().trim().min(1).max(60)).max(500).default([]),
    regex: z.array(z.string().min(1).max(100)).max(20).default([]),
  }),
  flood: z.object({ maxLines: z.number().int().min(3).max(100).default(15) }),
  length: z.object({ maxLength: z.number().int().min(50).max(4000).default(1500) }),
  charRepeat: z.object({ maxRun: z.number().int().min(4).max(100).default(12) }),
  newAccount: z.object({ minAgeDays: z.number().int().min(1).max(365).default(3) }),
} as const;

export const automodActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('delete') }),
  z.object({ type: z.literal('warn') }),
  z.object({ type: z.literal('timeout'), durationMs: z.number().int().min(10_000).max(28 * 86_400_000) }),
  z.object({ type: z.literal('notify') }),
  z.object({ type: z.literal('addToCase') }),
]);
export type AutomodAction = z.infer<typeof automodActionSchema>;

const snowflake = z.string().regex(/^\d{5,25}$/);

export const automodRuleInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(AUTOMOD_RULE_TYPES),
  enabled: z.boolean().default(false),
  /** Les nouvelles règles démarrent en simulation : elles journalisent sans agir. */
  simulate: z.boolean().default(true),
  config: z.record(z.string(), z.unknown()).default({}),
  actions: z.array(automodActionSchema).max(5).default([]),
  exemptRoleIds: z.array(snowflake).max(50).default([]),
  exemptUserIds: z.array(snowflake).max(100).default([]),
  exemptChannelIds: z.array(snowflake).max(100).default([]),
});
export type AutomodRuleInput = z.infer<typeof automodRuleInputSchema>;
export const automodRulePatchSchema = automodRuleInputSchema.partial().omit({ type: true });

export const automodConfigSchema = z.object({
  /** Interrupteur général : tant qu'il est désactivé, aucune règle n'est évaluée. */
  enabled: z.boolean().default(false),
});
export type AutomodConfig = z.infer<typeof automodConfigSchema>;
