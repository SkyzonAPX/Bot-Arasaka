import { eraseMemberData } from '@arasaka/core';
import { SlashCommandBuilder } from 'discord.js';
import { confirmAction } from '../components/confirm';
import { defineCommand } from './registry';
import { infoEmbed, successEmbed } from './responses';

export const privacyCommand = defineCommand({
  data: new SlashCommandBuilder()
    .setName('privacy')
    .setDescription('Données personnelles')
    .addSubcommand((s) =>
      s.setName('erase').setDescription('Effacer les données personnelles d’un membre (irréversible)')
        .addUserOption((o) => o.setName('membre').setDescription('Membre concerné').setRequired(true)),
    ),
  permission: { erase: 'access.manage' },
  async run(ctx) {
    const user = ctx.interaction.options.getUser('membre', true);
    const ok = await confirmAction(ctx, 'Effacer les données personnelles', `Cible : <@${user.id}>\nNoms, avatars, contenus de messages et notes seront effacés. Les sanctions sont conservées sous un identifiant haché. **Irréversible.**`);
    if (!ok) {
      await ctx.reply({ embeds: [infoEmbed('Action annulée.')], components: [] });
      return;
    }
    const { erasedRef } = await eraseMemberData(ctx.services, ctx.actor, user.id);
    await ctx.reply({ embeds: [successEmbed(`Données effacées (référence \`${erasedRef}\`).`)], components: [] });
  },
});
