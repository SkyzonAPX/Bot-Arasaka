import type { ActivityIngestor, ServiceContext } from '@arasaka/core';
import { Events, type Client } from 'discord.js';
import { registerActivityEvents } from './activity';
import { registerAutocomplete } from './autocomplete';
import { registerAutomodEvents } from './automod';
import { registerReportEvents } from './reports';
import { registerSecurityEvents } from './security';
import { registerTicketEvents } from './tickets';
import { registerWelcomeEvents } from './welcome';
import { registerPollComponents } from '../components/polls';
import { registerRolePanelComponents } from '../components/rolePanels';
import { registerLoggingEvents } from './logging';
import { registerMemberEvents } from './members';
import { handleCustomCommand } from '../customCommands';
import { executeCommand, type CommandRegistry, type CommandRuntime } from '../commands/registry';

export interface EventDeps {
  client: Client;
  registry: CommandRegistry;
  services: ServiceContext;
  runtime: CommandRuntime;
  ingestor: ActivityIngestor;
}

/** Branche les événements Discord. Les modules ajoutent leurs écouteurs ici (un fichier par domaine). */
export function registerDiscordEvents(deps: EventDeps): void {
  const { client, registry, services, runtime, ingestor } = deps;

  client.on(Events.InteractionCreate, (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    const run = registry.get(interaction.commandName) ? executeCommand(registry, interaction, services, runtime) : handleCustomCommand(interaction, services);
    run.catch((error: unknown) => {
      services.logger.error({ err: error }, 'échec du traitement de l’interaction');
    });
  });

  registerAutocomplete(client, services);
  registerActivityEvents(client, services, ingestor); // avant les membres : lit `leftAt` avant sa remise à zéro
  registerMemberEvents(client, services);
  registerLoggingEvents(client, services);
  registerAutomodEvents(client, services);
  registerSecurityEvents(client, services);
  registerTicketEvents(client, services);
  registerReportEvents(client, services);
  registerWelcomeEvents(client, services);
  registerRolePanelComponents(client, services);
  registerPollComponents(client, services);

  client.once(Events.ClientReady, (ready) => {
    services.logger.info({ tag: ready.user.tag }, 'bot connecté');
    void services.bus.emit({ type: 'bot.status', guildId: services.guildId, at: new Date(), data: { online: true } });
  });

  client.on(Events.ShardDisconnect, () => {
    void services.bus.emit({ type: 'bot.status', guildId: services.guildId, at: new Date(), data: { online: false } });
  });
}
