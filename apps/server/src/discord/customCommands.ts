import {
  AppError,
  enabledCustomCommands,
  executeCustomCommand,
  customCommandMeta,
  type ServiceContext,
} from '@arasaka/core';
import {
  MessageFlags,
  REST,
  Routes,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type RESTPostAPIApplicationCommandsJSONBody,
} from 'discord.js';
import { buildRegistry } from './commands';
import { reportMenusPayload } from './commands/reportMenus';
import { errorEmbed } from './commands/responses';

type Defs = Awaited<ReturnType<typeof enabledCustomCommands>>;

/** Construit le JSON Discord des commandes personnalisées (les options obligatoires d'abord est garanti à l'enregistrement). */
export function customCommandsPayload(defs: Defs): RESTPostAPIApplicationCommandsJSONBody[] {
  return defs.map((d) => {
    const b = new SlashCommandBuilder().setName(d.name).setDescription(d.description).setDMPermission(false);
    for (const o of d.options) {
      switch (o.type) {
        case 'string': b.addStringOption((x) => x.setName(o.name).setDescription(o.description).setRequired(o.required).setMaxLength(1000)); break;
        case 'integer': b.addIntegerOption((x) => x.setName(o.name).setDescription(o.description).setRequired(o.required)); break;
        case 'number': b.addNumberOption((x) => x.setName(o.name).setDescription(o.description).setRequired(o.required)); break;
        case 'boolean': b.addBooleanOption((x) => x.setName(o.name).setDescription(o.description).setRequired(o.required)); break;
        case 'user': b.addUserOption((x) => x.setName(o.name).setDescription(o.description).setRequired(o.required)); break;
        case 'channel': b.addChannelOption((x) => x.setName(o.name).setDescription(o.description).setRequired(o.required)); break;
        case 'role': b.addRoleOption((x) => x.setName(o.name).setDescription(o.description).setRequired(o.required)); break;
      }
    }
    return b.toJSON();
  });
}

export interface SyncConfig {
  token: string;
  clientId: string;
  guildId: string;
}

/** Publie sur Discord les commandes intégrées, les menus de signalement et les commandes personnalisées actives. */
export async function syncGuildCommands(ctx: Pick<ServiceContext, 'prisma' | 'guildId'>, cfg: SyncConfig): Promise<number> {
  const custom = customCommandsPayload(await enabledCustomCommands(ctx));
  const payload = [...buildRegistry().payload(), ...reportMenusPayload(), ...custom];
  await new REST().setToken(cfg.token).put(Routes.applicationGuildCommands(cfg.clientId, cfg.guildId), { body: payload });
  return custom.length;
}

/** Traite une commande slash inconnue du registre : commande personnalisée, ou « inconnue ». */
export async function handleCustomCommand(interaction: ChatInputCommandInteraction, ctx: ServiceContext): Promise<void> {
  const meta = interaction.guildId === ctx.guildId ? await customCommandMeta(ctx, interaction.commandName) : null;
  if (!meta) {
    await interaction.reply({ embeds: [errorEmbed('Commande inconnue.')], flags: MessageFlags.Ephemeral });
    return;
  }
  const options: Record<string, string | number | boolean> = {};
  for (const o of interaction.options.data) {
    if (o.value !== undefined && o.value !== null) options[o.name] = o.value;
  }
  try {
    await interaction.deferReply(meta.ephemeral ? { flags: MessageFlags.Ephemeral } : {});
    const result = await executeCustomCommand(ctx, { name: interaction.commandName, userId: interaction.user.id, channelId: interaction.channelId, options });
    await interaction.editReply({ content: result.content, allowedMentions: { parse: [] } });
  } catch (error) {
    if (!(error instanceof AppError)) ctx.logger.error({ err: error, command: interaction.commandName }, 'erreur de commande personnalisée');
    const message = error instanceof AppError ? error.message : 'Une erreur interne est survenue. Réessayez plus tard.';
    // Une erreur n'est montrée qu'à l'auteur : on remplace la réponse publique en différé par un message privé.
    if (meta.ephemeral) await interaction.editReply({ embeds: [errorEmbed(message)] }).catch(() => undefined);
    else {
      await interaction.deleteReply().catch(() => undefined);
      await interaction.followUp({ embeds: [errorEmbed(message)], flags: MessageFlags.Ephemeral }).catch(() => undefined);
    }
  }
}
