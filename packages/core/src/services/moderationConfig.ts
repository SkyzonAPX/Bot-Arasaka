import { defaultModerationConfig, moderationConfigSchema, type ModerationConfig } from '@arasaka/shared';
import type { ServiceContext } from '../context';

/** Lit la configuration de modération du serveur (valeurs par défaut si absente ou invalide). */
export async function loadModerationConfig(ctx: ServiceContext): Promise<ModerationConfig> {
  const row = await ctx.prisma.guildConfig.findUnique({ where: { guildId: ctx.guildId }, select: { config: true } });
  const raw = (row?.config as { moderation?: unknown } | null)?.moderation;
  if (raw === undefined) return defaultModerationConfig;
  const parsed = moderationConfigSchema.safeParse(raw);
  if (!parsed.success) {
    ctx.logger.warn({ issues: parsed.error.issues.length }, 'configuration de modération invalide, valeurs par défaut utilisées');
    return defaultModerationConfig;
  }
  return parsed.data;
}
