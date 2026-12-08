import { z } from 'zod';

export const AUTOMATION_RULE_IDS = ['sanctionThresholdAlert', 'firstSanctionCase', 'joinNotification', 'spamAlert', 'repeatBehaviorAlert'] as const;
export type AutomationRuleId = (typeof AUTOMATION_RULE_IDS)[number];

export const AUTOMATION_RULE_META: Record<AutomationRuleId, { label: string; description: string }> = {
  sanctionThresholdAlert: { label: 'Alerte au seuil de sanctions', description: 'Prévient l’équipe quand un membre atteint un nombre de sanctions sur une période.' },
  firstSanctionCase: { label: 'Dossier à la première sanction', description: 'Ouvre un dossier de modération quand un membre reçoit sa première sanction.' },
  joinNotification: { label: 'Alerte compte récent', description: 'Prévient l’équipe quand un compte très récent rejoint le serveur.' },
  spamAlert: { label: 'Alerte rafale de messages', description: 'Prévient l’équipe quand un membre envoie beaucoup de messages en peu de temps.' },
  repeatBehaviorAlert: { label: 'Alerte comportement répété', description: 'Prévient l’équipe quand un membre reçoit plusieurs fois la même sanction.' },
};

const rule = <P extends z.ZodRawShape>(params: P) =>
  z.object({
    enabled: z.boolean().default(false),
    /** Mode simulation : la règle journalise ce qu'elle ferait sans rien faire. */
    simulate: z.boolean().default(true),
    params: z.object(params).prefault({} as never),
  });

export const CUSTOM_RULE_SANCTION_TYPES = ['WARN', 'TIMEOUT', 'KICK', 'SOFTBAN', 'BAN'] as const;
export const CUSTOM_RULE_ACTIONS = ['alert', 'openCase'] as const;

/**
 * Règle personnalisée (constructeur) : « quand un membre reçoit une sanction parmi [types] et en cumule au moins N
 * sur M jours, alors [alerter | ouvrir un dossier] ». Comme les règles intégrées : jamais de sanction automatique,
 * simulation par défaut.
 */
export const customRuleSchema = z.object({
  id: z.string().regex(/^[a-z0-9]{6,24}$/),
  name: z.string().trim().min(1).max(60),
  enabled: z.boolean().default(false),
  simulate: z.boolean().default(true),
  sanctionTypes: z.array(z.enum(CUSTOM_RULE_SANCTION_TYPES)).min(1).max(5),
  minCount: z.number().int().min(1).max(50).default(2),
  windowDays: z.number().int().min(1).max(365).default(30),
  action: z.enum(CUSTOM_RULE_ACTIONS).default('alert'),
});
export type CustomRule = z.infer<typeof customRuleSchema>;

export const automationsConfigSchema = z.object({
  enabled: z.boolean().default(true),
  alertChannelId: z.string().regex(/^\d{5,25}$/).nullable().default(null),
  /** Rapport hebdomadaire publié dans un salon (désactivé par défaut). Jour 0 = dimanche, heure en UTC. */
  weeklyReport: z
    .object({
      enabled: z.boolean().default(false),
      channelId: z.string().regex(/^\d{5,25}$/).nullable().default(null),
      weekday: z.number().int().min(0).max(6).default(1),
      hourUtc: z.number().int().min(0).max(23).default(8),
    })
    .prefault({}),
  custom: z.array(customRuleSchema).max(20).default([]).refine((rules) => new Set(rules.map((r) => r.id)).size === rules.length, 'Identifiants de règle en double.'),
  rules: z
    .object({
      sanctionThresholdAlert: rule({ threshold: z.number().int().min(2).max(50).default(3), windowDays: z.number().int().min(1).max(365).default(30) }).prefault({}),
      firstSanctionCase: rule({}).prefault({}),
      joinNotification: rule({ maxAccountAgeDays: z.number().int().min(1).max(90).default(7) }).prefault({}),
      spamAlert: rule({ messages: z.number().int().min(5).max(100).default(15), windowSeconds: z.number().int().min(3).max(120).default(10) }).prefault({}),
      repeatBehaviorAlert: rule({ occurrences: z.number().int().min(2).max(20).default(3), windowDays: z.number().int().min(1).max(365).default(7) }).prefault({}),
    })
    .prefault({}),
});
export type AutomationsConfig = z.infer<typeof automationsConfigSchema>;
