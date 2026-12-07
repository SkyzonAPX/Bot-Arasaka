import { Client, GatewayIntentBits, Partials } from 'discord.js';

/** Intents strictement nécessaires. GuildPresences uniquement si explicitement activé. */
export function createDiscordClient(options: { presence: boolean }): Client {
  const intents = [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
  ];
  if (options.presence) intents.push(GatewayIntentBits.GuildPresences);
  return new Client({
    intents,
    partials: [Partials.Message, Partials.GuildMember],
    allowedMentions: { parse: [], repliedUser: false },
  });
}
