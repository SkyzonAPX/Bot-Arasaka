import { NotFoundError, addRole, removeRole } from '@arasaka/core';
import { SlashCommandBuilder } from 'discord.js';
import { done, durationOption, readDuration, reasonOption, targetOption } from './helpers';
import { defineCommand } from './registry';
import { infoEmbed } from './responses';

const roleOption = (o: import('discord.js').SlashCommandRoleOption) => o.setName('role').setDescription('Le rôle').setRequired(true);

export const roleCommand = defineCommand({
  data: new SlashCommandBuilder()
    .setName('role')
    .setDescription('Gestion des rôles')
    .addSubcommand((s) =>
      s.setName('add').setDescription('Ajoute un rôle').addUserOption(targetOption).addRoleOption(roleOption).addStringOption(durationOption(false)).addStringOption(reasonOption(false)),
    )
    .addSubcommand((s) => s.setName('remove').setDescription('Retire un rôle').addUserOption(targetOption).addRoleOption(roleOption).addStringOption(reasonOption(false)))
    .addSubcommand((s) => s.setName('info').setDescription('Informations sur un rôle').addRoleOption(roleOption))
    .addSubcommand((s) => s.setName('members').setDescription('Membres connus ayant ce rôle').addRoleOption(roleOption)),
  permission: { add: 'member.role', remove: 'member.role', info: 'member.view', members: 'member.view' },
  async run(ctx) {
    const i = ctx.interaction;
    const { services, actor } = ctx;
    const role = i.options.getRole('role', true);
    const reason = i.options.getString('motif');
    const extra = reason ? { reason } : {};
    switch (ctx.subcommand.name) {
      case 'add': {
        const durationMs = readDuration(i);
        const res = await addRole(services, actor, {
          targetId: i.options.getUser('membre', true).id,
          roleId: role.id,
          ...(durationMs ? { durationMs } : {}),
          ...extra,
        });
        await ctx.reply(done('Rôle ajouté', res));
        return;
      }
      case 'remove': {
        const res = await removeRole(services, actor, { targetId: i.options.getUser('membre', true).id, roleId: role.id, ...extra });
        await ctx.reply(done('Rôle retiré', res));
        return;
      }
      case 'info': {
        const found = (await services.gateway.listRoles()).find((r) => r.id === role.id);
        if (!found) throw new NotFoundError('Rôle introuvable.');
        await ctx.reply({
          embeds: [
            infoEmbed(found.name).addFields(
              { name: 'Position', value: String(found.position), inline: true },
              { name: 'Géré par une intégration', value: found.managed ? 'Oui' : 'Non', inline: true },
              { name: 'Permissions sensibles', value: found.permissions.join(', ') || 'Aucune' },
            ),
          ],
        });
        return;
      }
      default: {
        const rows = await services.prisma.memberProfile.findMany({
          where: { guildId: services.guildId, roleIds: { has: role.id }, leftAt: null, erasedAt: null },
          take: 30,
          orderBy: { username: 'asc' },
        });
        await ctx.reply({ embeds: [infoEmbed(`Membres (${rows.length}${rows.length === 30 ? '+' : ''})`, rows.map((r) => `<@${r.userId}>`).join(' ') || 'Aucun membre connu.')] });
      }
    }
  },
});
