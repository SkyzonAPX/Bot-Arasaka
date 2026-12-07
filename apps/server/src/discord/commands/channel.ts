import { ValidationError, lockChannel, setSlowmode, unlockChannel } from '@arasaka/core';
import { SlashCommandBuilder } from 'discord.js';
import { done, reasonOption } from './helpers';
import { defineCommand } from './registry';
import { infoEmbed } from './responses';

export const channelCommand = defineCommand({
  data: new SlashCommandBuilder()
    .setName('channel')
    .setDescription('Gestion des salons')
    .addSubcommand((s) => s.setName('lock').setDescription('Verrouille le salon courant').addStringOption(reasonOption(false)))
    .addSubcommand((s) => s.setName('unlock').setDescription('Déverrouille le salon courant').addStringOption(reasonOption(false)))
    .addSubcommand((s) =>
      s.setName('slowmode').setDescription('Règle le mode lent').addIntegerOption((o) => o.setName('secondes').setDescription('0 à 21600').setRequired(true).setMinValue(0).setMaxValue(21600)),
    )
    .addSubcommand((s) => s.setName('info').setDescription('Informations sur le salon courant')),
  permission: { lock: 'channel.manage', unlock: 'channel.manage', slowmode: 'channel.manage', info: 'member.view' },
  async run(ctx) {
    const i = ctx.interaction;
    const { services, actor } = ctx;
    const channelId = i.channelId;
    const reason = i.options.getString('motif');
    const extra = reason ? { reason } : {};
    switch (ctx.subcommand.name) {
      case 'lock':
        await ctx.reply(done('Salon verrouillé', await lockChannel(services, actor, { channelId, ...extra })));
        return;
      case 'unlock':
        await ctx.reply(done('Salon déverrouillé', await unlockChannel(services, actor, { channelId, ...extra })));
        return;
      case 'slowmode':
        await ctx.reply(done('Mode lent mis à jour', await setSlowmode(services, actor, { channelId, seconds: i.options.getInteger('secondes', true) })));
        return;
      default: {
        const found = (await services.gateway.listChannels()).find((c) => c.id === channelId);
        if (!found) throw new ValidationError('Salon introuvable.');
        await ctx.reply({ embeds: [infoEmbed(`#${found.name}`).addFields({ name: 'Type', value: found.type, inline: true }, { name: 'Identifiant', value: found.id, inline: true })] });
      }
    }
  },
});
