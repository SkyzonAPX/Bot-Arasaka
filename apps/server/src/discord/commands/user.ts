import { addNote, getMemberProfile, listSanctions, sendDirectMessage, setNickname } from '@arasaka/core';
import { SlashCommandBuilder } from 'discord.js';
import { done, targetOption } from './helpers';
import { defineCommand } from './registry';
import { infoEmbed, successEmbed } from './responses';

const ts = (d: Date | null | undefined) => (d ? `<t:${Math.floor(d.getTime() / 1000)}:R>` : 'inconnu');

export const userCommand = defineCommand({
  data: new SlashCommandBuilder()
    .setName('user')
    .setDescription('Informations et actions sur un membre')
    .addSubcommand((s) => s.setName('info').setDescription('Informations générales').addUserOption(targetOption))
    .addSubcommand((s) => s.setName('profile').setDescription('Profil complet (sanctions, notes)').addUserOption(targetOption))
    .addSubcommand((s) => s.setName('history').setDescription('Historique des sanctions').addUserOption(targetOption))
    .addSubcommand((s) => s.setName('roles').setDescription('Rôles du membre').addUserOption(targetOption))
    .addSubcommand((s) =>
      s
        .setName('note')
        .setDescription('Ajoute une note interne')
        .addUserOption(targetOption)
        .addStringOption((o) => o.setName('contenu').setDescription('Texte de la note').setRequired(true).setMaxLength(2000)),
    )
    .addSubcommand((s) => s.setName('notes').setDescription('Notes internes du membre').addUserOption(targetOption))
    .addSubcommand((s) =>
      s
        .setName('rename')
        .setDescription('Change le pseudonyme')
        .addUserOption(targetOption)
        .addStringOption((o) => o.setName('pseudo').setDescription('Nouveau pseudonyme (vide : réinitialise)').setMaxLength(32)),
    )
    .addSubcommand((s) =>
      s
        .setName('message')
        .setDescription('Envoie un message privé au membre')
        .addUserOption(targetOption)
        .addStringOption((o) => o.setName('contenu').setDescription('Message').setRequired(true).setMaxLength(2000)),
    ),
  permission: {
    info: 'member.view',
    profile: 'member.view',
    history: 'sanction.view',
    roles: 'member.view',
    note: 'member.note',
    notes: 'member.note',
    rename: 'member.nickname',
    message: 'member.dm',
  },
  async run(ctx) {
    const i = ctx.interaction;
    const user = i.options.getUser('membre', true);
    const { services, actor } = ctx;
    switch (ctx.subcommand.name) {
      case 'info':
      case 'profile': {
        const p = await getMemberProfile(services, actor, user.id);
        const embed = infoEmbed(p.displayName ?? p.username)
          .setThumbnail(p.avatar)
          .addFields(
            { name: 'Identifiant', value: user.id, inline: true },
            { name: 'Présent', value: p.present ? 'Oui' : p.banned ? 'Banni' : 'Non', inline: true },
            { name: 'Arrivée', value: ts(p.joinedAt), inline: true },
            { name: 'Compte créé', value: ts(p.accountCreatedAt), inline: true },
          );
        if (ctx.subcommand.name === 'profile') {
          embed.addFields(
            { name: 'Avertissements actifs', value: String(p.activeWarns ?? 'non autorisé'), inline: true },
            { name: 'Sanctions', value: String(p.sanctions?.length ?? 'non autorisé'), inline: true },
            { name: 'Notes', value: String(p.notes?.length ?? 'non autorisé'), inline: true },
          );
        }
        await ctx.reply({ embeds: [embed] });
        return;
      }
      case 'history': {
        const page = await listSanctions(services, actor, { targetId: user.id }, { page: 0, pageSize: 15 });
        const lines = page.items.map((s) => `**#${s.caseNumber}** ${s.type} — ${s.status} — ${s.reason ?? 'sans motif'} (${ts(s.createdAt)})`);
        await ctx.reply({ embeds: [infoEmbed(`Historique (${page.total})`, lines.join('\n') || 'Aucune sanction.')] });
        return;
      }
      case 'roles': {
        const p = await getMemberProfile(services, actor, user.id);
        await ctx.reply({ embeds: [infoEmbed('Rôles', p.roleIds.map((r) => `<@&${r}>`).join(' ') || 'Aucun rôle.')] });
        return;
      }
      case 'note': {
        await addNote(services, actor, { targetId: user.id, content: i.options.getString('contenu', true) });
        await ctx.reply({ embeds: [successEmbed('Note ajoutée.')] });
        return;
      }
      case 'notes': {
        const p = await getMemberProfile(services, actor, user.id);
        const lines = (p.notes ?? []).slice(0, 10).map((n) => `• ${n.content} — <@${n.authorId}> ${ts(n.createdAt)}`);
        await ctx.reply({ embeds: [infoEmbed('Notes internes', lines.join('\n') || 'Aucune note.')] });
        return;
      }
      case 'rename': {
        const res = await setNickname(services, actor, { targetId: user.id, nickname: i.options.getString('pseudo') });
        await ctx.reply(done('Pseudonyme mis à jour', res));
        return;
      }
      default: {
        const res = await sendDirectMessage(services, actor, { targetId: user.id, content: i.options.getString('contenu', true) });
        await ctx.reply({ embeds: [successEmbed(res.dmDelivered ? 'Message envoyé.' : 'Message non délivré (messages privés fermés).')] });
      }
    }
  },
});
