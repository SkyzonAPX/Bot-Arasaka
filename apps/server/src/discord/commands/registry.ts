import {
  AppError,
  ForbiddenError,
  audit,
  requirePermission,
  type Actor,
  type PermissionKey,
  type ServiceContext,
} from '@arasaka/core';
import {
  MessageFlags,
  type ChatInputCommandInteraction,
  type Client,
  type InteractionEditReplyOptions,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import { errorEmbed } from './responses';

/** Permissions par sous-commande (`groupe/sous-commande` ou `sous-commande`) ; `__default` sert de repli. */
export type SubcommandPermissions = Record<string, PermissionKey | null>;

export interface CommandRuntime {
  client?: Client | undefined;
  startedAt: Date;
  version: string;
}

export interface CommandContext {
  interaction: ChatInputCommandInteraction;
  actor: Actor;
  services: ServiceContext;
  runtime: CommandRuntime;
  subcommand: { group: string | null; name: string | null };
  reply(payload: InteractionEditReplyOptions): Promise<void>;
}

export interface CommandDefinition {
  data: { name: string; toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody };
  /**
   * Permission requise. `null` = tout membre ayant un accès staff (au moins un droit).
   * Un accès sans aucun droit, ou absent, est toujours refusé.
   */
  permission: PermissionKey | null | SubcommandPermissions;
  /** Réponse visible seulement de l'auteur (défaut : oui). */
  ephemeral?: boolean;
  run(ctx: CommandContext): Promise<void>;
}

export function defineCommand(definition: CommandDefinition): CommandDefinition {
  return definition;
}

export class CommandRegistry {
  private readonly commands = new Map<string, CommandDefinition>();

  register(command: CommandDefinition): void {
    if (this.commands.has(command.data.name)) {
      throw new Error(`Commande « ${command.data.name} » déjà enregistrée.`);
    }
    this.commands.set(command.data.name, command);
  }

  get(name: string): CommandDefinition | undefined {
    return this.commands.get(name);
  }

  payload(): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
    return [...this.commands.values()].map((c) => c.data.toJSON());
  }
}

const EPHEMERAL = { flags: MessageFlags.Ephemeral } as const;

function requiredPermission(def: CommandDefinition, group: string | null, sub: string | null): PermissionKey | null {
  if (def.permission === null || typeof def.permission === 'string') return def.permission;
  const key = sub ? (group ? `${group}/${sub}` : sub) : '__default';
  const found = def.permission[key] ?? def.permission.__default;
  if (found === undefined) throw new Error(`Permission non définie pour /${def.data.name} ${key}`);
  return found;
}

function userMessage(error: unknown): string | null {
  return error instanceof AppError ? error.message : null;
}

/** Point d'entrée unique des slash commands : serveur, permissions, erreurs. */
export async function executeCommand(
  registry: CommandRegistry,
  interaction: ChatInputCommandInteraction,
  services: ServiceContext,
  runtime: CommandRuntime = { startedAt: new Date(), version: 'dev' },
): Promise<void> {
  const def = registry.get(interaction.commandName);
  if (!def) {
    await interaction.reply({ embeds: [errorEmbed('Commande inconnue.')], ...EPHEMERAL });
    return;
  }
  if (interaction.guildId !== services.guildId) {
    await interaction.reply({ embeds: [errorEmbed('Cette commande n’est utilisable que sur le serveur Arasaka.')], ...EPHEMERAL });
    return;
  }

  const actor: Actor = { source: 'discord', discordUserId: interaction.user.id, correlationId: interaction.id, commandId: interaction.id };
  const group = interaction.options.getSubcommandGroup(false);
  const sub = interaction.options.getSubcommand(false);
  const ephemeral = def.ephemeral ?? true;

  try {
    await interaction.deferReply(ephemeral ? EPHEMERAL : {});
    const key = requiredPermission(def, group, sub);
    if (key) {
      await requirePermission(services, actor, key);
    } else if ((await services.grantsFor(actor)).size === 0) {
      await audit(services, { actor, action: 'permission.denied', outcome: 'denied', meta: { command: def.data.name } });
      throw new ForbiddenError('Cette commande est réservée au staff.');
    }
    await def.run({
      interaction,
      actor,
      services,
      runtime,
      subcommand: { group, name: sub },
      reply: async (payload) => {
        await interaction.editReply(payload);
      },
    });
  } catch (error) {
    const known = userMessage(error);
    if (!known) services.logger.error({ err: error, command: def.data.name }, 'erreur de commande');
    const payload = { embeds: [errorEmbed(known ?? 'Une erreur interne est survenue. Réessayez plus tard.')] };
    if (interaction.deferred || interaction.replied) await interaction.editReply(payload);
    else await interaction.reply({ ...payload, ...EPHEMERAL });
  }
}
