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

export const automationsConfigSchema = z.object({
  enabled: z.boolean().default(true),
  alertChannelId: z.string().regex(/^\d{5,25}$/).nullable().default(null),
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
