import { STAFF_DISCLAIMER, compareStaff, periodRange, resolveAccess, searchAudit, staffActivity, type StaffRow } from '@arasaka/core';
import { SlashCommandBuilder, type SlashCommandSubcommandBuilder } from 'discord.js';
import { paginate } from '../components/pager';
import { tsFull } from './format';
import { defineCommand } from './registry';
import { infoEmbed } from './responses';

const staffOption = (o: import('discord.js').SlashCommandUserOption) => o.setName('membre').setDescription('Membre du staff (défaut : vous)');
const periodOption = (s: SlashCommandSubcommandBuilder) =>
  s.addStringOption((o) => o.setName('periode').setDescription('Période (défaut : mois)').addChoices({ name: 'Aujourd’hui', value: 'today' }, { name: 'Cette semaine', value: 'week' }, { name: 'Ce mois', value: 'month' }));
const periodOf = (v: string | null) => (v === 'today' || v === 'week' ? v : 'month');

const rowText = (r: StaffRow) =>
  `avertissements ${r.warns} · sourdines ${r.timeouts} · expulsions ${r.kicks} · bannissements ${r.bans} · débannissements ${r.unbans} · rôles ${r.roleChanges} · notes ${r.notes} · autres ${r.adminActions} — **total ${r.total}**`;

export const staffCommand = defineCommand({
  data: new SlashCommandBuilder()
    .setName('staff')
    .setDescription('Équipe de modération')
    .addSubcommand((s) => s.setName('info').setDescription('Rôle interne d’un membre du staff').addUserOption(staffOption))
    .addSubcommand((s) => periodOption(s.setName('activity').setDescription('Activité d’un modérateur').addUserOption(staffOption)))
    .addSubcommand((s) => periodOption(s.setName('statistics').setDescription('Statistiques de toute l’équipe')))
    .addSubcommand((s) => s.setName('history').setDescription('Historique des actions d’un modérateur').addUserOption(staffOption))
    .addSubcommand((s) => periodOption(s.setName('compare').setDescription('Compare des modérateurs').addUserOption((o) => o.setName('membre').setDescription('Premier modérateur').setRequired(true)).addUserOption((o) => o.setName('autre').setDescription('Second modérateur').setRequired(true))))
    .addSubcommand((s) => s.setName('permissions').setDescription('Permissions effectives').addUserOption(staffOption)),
  permission: { info: 'member.view', activity: 'staff.stats', statistics: 'staff.stats', history: 'audit.read', compare: 'staff.stats', permissions: 'member.view' },
  async run(ctx) {
    const { services, actor, interaction: i } = ctx;
    const user = i.options.getUser('membre') ?? i.user;
    const sub = ctx.subcommand.name;
    const range = periodRange(periodOf(i.options.getString('periode')), services.now());

    if (sub === 'activity' || sub === 'statistics') {
      const { rows } = await staffActivity(services, actor, { ...range, ...(sub === 'activity' ? { actorIds: [user.id] } : {}) });
      const lines = rows.slice(0, 15).map((r) => `<@${r.actorId}> : ${rowText(r)}`);
      await ctx.reply({ embeds: [infoEmbed(sub === 'activity' ? `Activité de ${user.username}` : 'Statistiques de l’équipe', lines.join('\n') || 'Aucune action sur la période.').setFooter({ text: STAFF_DISCLAIMER })] });
      return;
    }
    if (sub === 'compare') {
      const other = i.options.getUser('autre', true);
      const { rows } = await compareStaff(services, actor, [user.id, other.id], range);
      await ctx.reply({ embeds: [infoEmbed('Comparaison', rows.map((r) => `<@${r.actorId}> : ${rowText(r)}`).join('\n')).setFooter({ text: STAFF_DISCLAIMER })] });
      return;
    }
    if (sub === 'history') {
      const cursors: (string | undefined)[] = [undefined];
      await paginate(ctx, async (page) => {
        const r = await searchAudit(services, actor, { actorId: user.id, limit: 10, ...(cursors[page] ? { cursor: cursors[page] } : {}) });
        cursors[page + 1] = r.nextCursor ?? undefined;
        return { embed: infoEmbed(`Actions de ${user.username}`, r.items.map((e) => `${tsFull(e.at)} **${e.code}**${e.targetId && /^\d+$/.test(e.targetId) ? ` → <@${e.targetId}>` : ''}`).join('\n') || 'Aucune action.'), hasNext: r.nextCursor !== null };
      });
      return;
    }
    const access = await resolveAccess(services, user.id);
    if (!access.allowed) {
      await ctx.reply({ embeds: [infoEmbed(user.username, 'Aucun accès au tableau de bord.')] });
      return;
    }
    const embed = infoEmbed(user.username).addFields({ name: 'Rôle interne', value: access.role ?? 'inconnu', inline: true });
    if (sub === 'permissions') embed.addFields({ name: 'Permissions', value: [...access.grants].sort().join(', ') || 'Aucune' });
    await ctx.reply({ embeds: [embed] });
  },
});
