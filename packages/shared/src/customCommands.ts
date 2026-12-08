import { z } from 'zod';

const snowflake = z.string().regex(/^\d{5,25}$/);

/** Noms réservés : commandes intégrées du bot. Un test côté serveur vérifie que cette liste reste complète. */
export const BUILTIN_COMMAND_NAMES = ['bot', 'user', 'moderation', 'role', 'channel', 'server', 'staff', 'audit', 'privacy'] as const;

export const CUSTOM_COMMAND_LIMITS = { commands: 50, options: 5, actions: 10, scriptChars: 8000, cooldownMaxSeconds: 86_400 } as const;

export const COMMAND_OPTION_TYPES = ['string', 'integer', 'number', 'boolean', 'user', 'channel', 'role'] as const;
export type CommandOptionType = (typeof COMMAND_OPTION_TYPES)[number];

export const commandNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[\p{Ll}\p{N}_-]{1,32}$/u, 'Nom : 1 à 32 caractères (minuscules, chiffres, - et _).')
  .refine((n) => !(BUILTIN_COMMAND_NAMES as readonly string[]).includes(n), 'Ce nom est réservé à une commande intégrée.');

export const commandOptionSchema = z.object({
  name: z.string().trim().toLowerCase().regex(/^[\p{Ll}\p{N}_-]{1,32}$/u, 'Option : 1 à 32 caractères (minuscules, chiffres, - et _).'),
  description: z.string().trim().min(1).max(100),
  type: z.enum(COMMAND_OPTION_TYPES),
  required: z.boolean().default(false),
});
export type CommandOption = z.infer<typeof commandOptionSchema>;

/** Actions simples : toutes s'appliquent au membre qui lance la commande (jamais à un tiers). */
export const commandActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('reply'), content: z.string().trim().min(1).max(2000) }),
  z.object({ type: z.literal('random_reply'), choices: z.array(z.string().trim().min(1).max(500)).min(2).max(20) }),
  z.object({ type: z.literal('send_message'), channelId: snowflake, content: z.string().trim().min(1).max(2000) }),
  z.object({ type: z.literal('dm'), content: z.string().trim().min(1).max(2000) }),
  z.object({ type: z.literal('add_role'), roleId: snowflake }),
  z.object({ type: z.literal('remove_role'), roleId: snowflake }),
]);
export type CommandAction = z.infer<typeof commandActionSchema>;

export const customCommandBodySchema = z
  .object({
    name: commandNameSchema,
    description: z.string().trim().min(1).max(100),
    kind: z.enum(['actions', 'script']),
    options: z.array(commandOptionSchema).max(CUSTOM_COMMAND_LIMITS.options).default([]),
    actions: z.array(commandActionSchema).max(CUSTOM_COMMAND_LIMITS.actions).default([]),
    script: z.string().max(CUSTOM_COMMAND_LIMITS.scriptChars).default(''),
    allowedRoleIds: z.array(snowflake).max(25).default([]),
    cooldownSeconds: z.number().int().min(0).max(CUSTOM_COMMAND_LIMITS.cooldownMaxSeconds).default(0),
    ephemeral: z.boolean().default(false),
    enabled: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    const names = v.options.map((o) => o.name);
    if (new Set(names).size !== names.length) ctx.addIssue({ code: 'custom', message: 'Deux options portent le même nom.', path: ['options'] });
    const firstOptional = v.options.findIndex((o) => !o.required);
    if (firstOptional !== -1 && v.options.slice(firstOptional).some((o) => o.required)) {
      ctx.addIssue({ code: 'custom', message: 'Les options obligatoires doivent précéder les options facultatives.', path: ['options'] });
    }
    if (v.kind === 'actions' && v.actions.length === 0) ctx.addIssue({ code: 'custom', message: 'Ajoutez au moins une action.', path: ['actions'] });
    if (v.kind === 'script' && v.script.trim().length === 0) ctx.addIssue({ code: 'custom', message: 'Le script est vide.', path: ['script'] });
  });
export type CustomCommandBody = z.infer<typeof customCommandBodySchema>;

/** Édition partielle : bascule activée/désactivée sans renvoyer toute la définition. */
export const customCommandPatchSchema = z.object({ enabled: z.boolean() });
