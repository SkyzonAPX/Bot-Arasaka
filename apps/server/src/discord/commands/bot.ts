import { SlashCommandBuilder } from 'discord.js';
import { formatDuration } from './duration';
import { defineCommand } from './registry';
import { infoEmbed } from './responses';

export const botCommand = defineCommand({
  data: new SlashCommandBuilder()
    .setName('bot')
    .setDescription('État et informations du bot')
    .addSubcommand((s) => s.setName('status').setDescription('Affiche l’état du bot'))
    .addSubcommand((s) => s.setName('information').setDescription('Affiche les informations du bot'))
    .addSubcommand((s) => s.setName('ping').setDescription('Mesure la latence du bot')),
  permission: { ping: null, status: null, information: null },
  async run(ctx) {
    const { runtime, subcommand } = ctx;
    const ws = runtime.client?.ws.ping ?? -1;
    const uptime = formatDuration(Date.now() - runtime.startedAt.getTime());
    const latency = ws >= 0 ? `${ws} ms` : 'indisponible';
    switch (subcommand.name) {
      case 'ping':
        await ctx.reply({ embeds: [infoEmbed('🏓 Pong', `Latence passerelle : **${latency}**`)] });
        return;
      case 'status':
        await ctx.reply({
          embeds: [
            infoEmbed('État du bot').addFields(
              { name: 'Connexion', value: runtime.client?.isReady() ? 'En ligne' : 'Hors ligne', inline: true },
              { name: 'Latence', value: latency, inline: true },
              { name: 'Disponibilité', value: uptime, inline: true },
            ),
          ],
        });
        return;
      default:
        await ctx.reply({
          embeds: [
            infoEmbed('Arasaka Admin').addFields(
              { name: 'Version', value: runtime.version, inline: true },
              { name: 'Disponibilité', value: uptime, inline: true },
            ),
          ],
        });
    }
  },
});
