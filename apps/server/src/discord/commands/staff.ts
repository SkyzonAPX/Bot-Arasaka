import { resolveAccess } from '@arasaka/core';
import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from './registry';
import { infoEmbed } from './responses';

const staffOption = (o: import('discord.js').SlashCommandUserOption) => o.setName('membre').setDescription('Membre du staff (défaut : vous)');

export const staffCommand = defineCommand({
  data: new SlashCommandBuilder()
    .setName('staff')
    .setDescription('Équipe de modération')
    .addSubcommand((s) => s.setName('info').setDescription('Rôle interne d’un membre du staff').addUserOption(staffOption))
    .addSubcommand((s) => s.setName('activity').setDescription('Activité de modération (30 jours)').addUserOption(staffOption))
    .addSubcommand((s) => s.setName('permissions').setDescription('Permissions effectives').addUserOption(staffOption)),
  permission: { info: 'member.view', activity: 'sanction.view', permissions: 'member.view' },
  async run(ctx) {
    const { services, interaction } = ctx;
    const user = interaction.options.getUser('membre') ?? interaction.user;
    if (ctx.subcommand.name === 'activity') {
      const since = new Date(services.now().getTime() - 30 * 86_400_000);
      const rows = await services.prisma.sanction.groupBy({
        by: ['type'],
        where: { guildId: services.guildId, moderatorId: user.id, createdAt: { gte: since } },
        _count: true,
      });
      const lines = rows.map((r) => `${r.type} : ${r._count}`).join('\n');
      await ctx.reply({ embeds: [infoEmbed(`Activité de ${user.username}`, lines || 'Aucune action sur 30 jours.')] });
      return;
    }
    const access = await resolveAccess(services, user.id);
    if (!access.allowed) {
      await ctx.reply({ embeds: [infoEmbed(user.username, 'Aucun accès au tableau de bord.')] });
      return;
    }
    const embed = infoEmbed(user.username).addFields({ name: 'Rôle interne', value: access.role ?? 'inconnu', inline: true });
    if (ctx.subcommand.name === 'permissions') embed.addFields({ name: 'Permissions', value: [...access.grants].sort().join(', ') || 'Aucune' });
    await ctx.reply({ embeds: [embed] });
  },
});
