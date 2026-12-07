import { getOverview } from '@arasaka/core';
import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from './registry';
import { infoEmbed } from './responses';

export const serverCommand = defineCommand({
  data: new SlashCommandBuilder()
    .setName('server')
    .setDescription('Informations sur le serveur')
    .addSubcommand((s) => s.setName('info').setDescription('Informations générales'))
    .addSubcommand((s) => s.setName('stats').setDescription('Statistiques des 30 derniers jours')),
  permission: { info: 'member.view', stats: 'member.view' },
  async run(ctx) {
    const o = await getOverview(ctx.services, ctx.actor);
    if (ctx.subcommand.name === 'info') {
      await ctx.reply({
        embeds: [infoEmbed(o.guild.name).setThumbnail(o.guild.iconUrl).addFields({ name: 'Membres', value: String(o.guild.memberCount), inline: true }, { name: 'Sanctions actives', value: String(o.activeSanctions ?? 'non autorisé'), inline: true })],
      });
      return;
    }
    const joins = o.members.reduce((n, m) => n + m.joins, 0);
    const leaves = o.members.reduce((n, m) => n + m.leaves, 0);
    const types = Object.entries(o.sanctionsByType ?? {}).map(([t, n]) => `${t} : ${n}`).join('\n');
    await ctx.reply({
      embeds: [
        infoEmbed('Statistiques (30 jours)').addFields(
          { name: 'Arrivées', value: String(joins), inline: true },
          { name: 'Départs', value: String(leaves), inline: true },
          { name: 'Sanctions', value: types || 'Aucune' },
        ),
      ],
    });
  },
});
