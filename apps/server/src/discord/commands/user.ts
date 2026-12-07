import {
  addNote, addTag, deleteNote, getEffectivePermissions, getMemberActivity, getMemberAnalytics, getMemberProfile, getTimeline,
  listSanctions, listVoiceSessions, removeTag, searchAudit, sendDirectMessage, setNickname,
} from '@arasaka/core';
import { SlashCommandBuilder, type SlashCommandSubcommandBuilder } from 'discord.js';
import { paginate } from '../components/pager';
import { bars, fmtDuration, timelineLine, ts, tsFull } from './format';
import { done, targetOption } from './helpers';
import { defineCommand } from './registry';
import { infoEmbed, successEmbed } from './responses';

const PAGE = 10;
const DAY = 86_400_000;
const withTarget = (name: string, desc: string, extra?: (s: SlashCommandSubcommandBuilder) => SlashCommandSubcommandBuilder) => (s: SlashCommandSubcommandBuilder) => {
  const b = s.setName(name).setDescription(desc).addUserOption(targetOption);
  return extra ? extra(b) : b;
};
const tagOption = (s: SlashCommandSubcommandBuilder) => s.addStringOption((o) => o.setName('etiquette').setDescription('Étiquette (a-z, 0-9, _ -)').setRequired(true).setMaxLength(32));

export const userCommand = defineCommand({
  data: new SlashCommandBuilder()
    .setName('user')
    .setDescription('Dossier d’un membre')
    .addSubcommand(withTarget('info', 'Informations générales'))
    .addSubcommand(withTarget('profile', 'Profil complet (sanctions, notes, données internes)'))
    .addSubcommand(withTarget('activity', 'Activité récente (messages, vocal)'))
    .addSubcommand(withTarget('timeline', 'Chronologie complète du membre'))
    .addSubcommand(withTarget('history', 'Historique des sanctions'))
    .addSubcommand(withTarget('logs', 'Actions du staff sur ce membre (journal d’audit)'))
    .addSubcommand(withTarget('analytics', 'Statistiques sur 30 jours'))
    .addSubcommand(withTarget('roles', 'Rôles et permissions effectives'))
    .addSubcommand(withTarget('notes', 'Notes internes du membre'))
    .addSubcommand(withTarget('note-add', 'Ajoute une note interne', (s) => s.addStringOption((o) => o.setName('contenu').setDescription('Texte de la note').setRequired(true).setMaxLength(2000))))
    .addSubcommand(withTarget('note-remove', 'Supprime une note interne', (s) => s.addStringOption((o) => o.setName('note').setDescription('Identifiant de la note (voir /user notes)').setRequired(true).setMaxLength(40))))
    .addSubcommand(withTarget('tags', 'Étiquettes du membre'))
    .addSubcommand(withTarget('tag-add', 'Ajoute une étiquette', tagOption))
    .addSubcommand(withTarget('tag-remove', 'Retire une étiquette', tagOption))
    .addSubcommand(withTarget('warnings', 'Avertissements du membre'))
    .addSubcommand(withTarget('sanctions', 'Toutes les sanctions du membre'))
    .addSubcommand(withTarget('messages-stats', 'Statistiques de messages (sans contenu)'))
    .addSubcommand(withTarget('voice-history', 'Historique des sessions vocales'))
    .addSubcommand(withTarget('rename', 'Change le pseudonyme', (s) => s.addStringOption((o) => o.setName('pseudo').setDescription('Nouveau pseudonyme (vide : réinitialise)').setMaxLength(32))))
    .addSubcommand(withTarget('message', 'Envoie un message privé au membre', (s) => s.addStringOption((o) => o.setName('contenu').setDescription('Message').setRequired(true).setMaxLength(2000)))),
  permission: {
    info: 'member.view', profile: 'member.view', activity: 'activity.read', timeline: 'activity.read', history: 'sanction.view', logs: 'audit.read',
    analytics: 'activity.read', roles: 'member.view', notes: 'member.note', 'note-add': 'member.note', 'note-remove': 'member.note',
    tags: 'member.tags', 'tag-add': 'member.tags', 'tag-remove': 'member.tags', warnings: 'sanction.view', sanctions: 'sanction.view',
    'messages-stats': 'activity.read', 'voice-history': 'activity.read', rename: 'member.nickname', message: 'member.dm',
  },
  async run(ctx) {
    const i = ctx.interaction;
    const user = i.options.getUser('membre', true);
    const { services, actor } = ctx;
    const sub = ctx.subcommand.name;
    switch (sub) {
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
        if (sub === 'profile') {
          embed.addFields(
            { name: 'Avertissements actifs', value: String(p.activeWarns ?? 'non autorisé'), inline: true },
            { name: 'Sanctions', value: String(p.sanctions?.length ?? 'non autorisé'), inline: true },
            { name: 'Notes', value: String(p.notes?.length ?? 'non autorisé'), inline: true },
          );
          if (p.tags) embed.addFields({ name: 'Étiquettes', value: p.tags.join(', ') || 'aucune', inline: true });
          if (p.category !== null || p.trustLevel !== null) {
            embed.addFields(
              { name: 'Catégorie', value: p.category ?? 'aucune', inline: true },
              { name: 'Confiance', value: `${p.trustLevel ?? 0}/5`, inline: true },
              { name: 'Surveillance', value: p.watchStatus ?? 'none', inline: true },
            );
          }
          if (p.messageCount !== null) embed.addFields({ name: 'Messages observés', value: String(p.messageCount), inline: true });
        }
        await ctx.reply({ embeds: [embed] });
        return;
      }
      case 'activity': {
        const a = await getMemberActivity(services, actor, user.id);
        const embed = infoEmbed(`Activité de ${user.username}`).addFields(
          { name: 'Messages (7 j)', value: String(a.messagesLast7Days), inline: true },
          { name: 'Messages (30 j)', value: String(a.messagesLast30Days), inline: true },
          { name: 'Dernière activité', value: ts(a.lastActivityAt), inline: true },
          { name: 'Sessions vocales', value: `${a.voiceSessions} (${fmtDuration(a.voiceTotalSec)})`, inline: true },
          { name: 'En vocal', value: a.inVoiceNow ? 'Oui' : 'Non', inline: true },
        );
        embed.setFooter({ text: a.observedSince ? `Observé depuis le ${a.observedSince.toLocaleDateString('fr-FR')} — rien n’est reconstitué avant.` : 'Aucune activité observée pour l’instant.' });
        await ctx.reply({ embeds: [embed] });
        return;
      }
      case 'timeline': {
        const cursors: (string | undefined)[] = [undefined];
        await paginate(ctx, async (page) => {
          const r = await getTimeline(services, actor, user.id, { limit: PAGE, ...(cursors[page] ? { cursor: cursors[page] } : {}) });
          cursors[page + 1] = r.nextCursor ?? undefined;
          return { embed: infoEmbed(`Chronologie de ${user.username}`, r.items.map(timelineLine).join('\n') || 'Aucun événement enregistré.'), hasNext: r.nextCursor !== null };
        });
        return;
      }
      case 'history':
      case 'sanctions':
      case 'warnings': {
        await paginate(ctx, async (page) => {
          const r = await listSanctions(services, actor, { targetId: user.id, ...(sub === 'warnings' ? { type: 'WARN' as const } : {}) }, { page, pageSize: PAGE });
          const lines = r.items.map((s) => `**#${s.caseNumber}** ${s.type} — ${s.status} — ${s.reason ?? 'sans motif'} (${ts(s.createdAt)})`);
          return { embed: infoEmbed(`${sub === 'warnings' ? 'Avertissements' : 'Sanctions'} (${r.total})`, lines.join('\n') || 'Aucune entrée.'), hasNext: (page + 1) * PAGE < r.total };
        });
        return;
      }
      case 'logs': {
        const cursors: (string | undefined)[] = [undefined];
        await paginate(ctx, async (page) => {
          const r = await searchAudit(services, actor, { targetId: user.id, limit: PAGE, ...(cursors[page] ? { cursor: cursors[page] } : {}) });
          cursors[page + 1] = r.nextCursor ?? undefined;
          const lines = r.items.map((e) => `${tsFull(e.at)} **${e.code}** par <@${e.actorId}>${e.reason ? ` — ${e.reason}` : ''}`);
          return { embed: infoEmbed(`Journal — ${user.username}`, lines.join('\n') || 'Aucune action enregistrée.'), hasNext: r.nextCursor !== null };
        });
        return;
      }
      case 'analytics':
      case 'messages-stats': {
        const to = services.now();
        const a = await getMemberAnalytics(services, actor, user.id, { from: new Date(to.getTime() - 30 * DAY), to, compareTo: { from: new Date(to.getTime() - 60 * DAY), to: new Date(to.getTime() - 30 * DAY) } });
        const embed = infoEmbed(`Statistiques de ${user.username} (30 jours)`).addFields({ name: 'Messages', value: `${a.messages.total}${a.comparison ? ` (${a.comparison.messages.diff >= 0 ? '+' : ''}${a.comparison.messages.diff} vs 30 j précédents)` : ''}`, inline: true });
        if (sub === 'messages-stats') {
          embed.addFields({ name: 'Salons principaux', value: a.messages.topChannels.map((c) => `<#${c.channelId}> : ${c.count}`).join('\n') || 'aucun' });
          embed.addFields({ name: 'Heures les plus actives (UTC)', value: bars(a.messages.byHour.slice(0, 24).map((v) => v).filter((_, h) => h % 3 === 0), Array.from({ length: 8 }, (_, k) => `${k * 3}h`)) });
        } else {
          embed.addFields(
            { name: 'Vocal', value: `${a.voice.sessions} session(s), ${fmtDuration(a.voice.totalSec)}`, inline: true },
            { name: 'Sanctions', value: String(a.sanctionEvolution.reduce((n, d) => n + d.count, 0)), inline: true },
            { name: 'Jours', value: bars(['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].map((_, k) => a.messages.byWeekday[(k + 1) % 7] ?? 0), ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim']) },
          );
        }
        embed.setFooter({ text: a.observed.messagesSince ? `Observé depuis le ${a.observed.messagesSince.toLocaleDateString('fr-FR')}.` : 'Aucune donnée observée avant aujourd’hui.' });
        await ctx.reply({ embeds: [embed] });
        return;
      }
      case 'voice-history': {
        const befores: (Date | undefined)[] = [undefined];
        await paginate(ctx, async (page) => {
          const r = await listVoiceSessions(services, actor, user.id, { limit: PAGE, ...(befores[page] ? { before: befores[page] } : {}) });
          befores[page + 1] = r.nextBefore ?? undefined;
          const lines = r.items.map((s) => `${tsFull(s.startedAt)} <#${s.channelId}> — ${s.durationSec !== null ? fmtDuration(s.durationSec) : 'en cours'}${s.origin === 'inferred' ? ' *(durée déduite)*' : ''}`);
          return { embed: infoEmbed(`Vocal — ${user.username}`, lines.join('\n') || 'Aucune session enregistrée.'), hasNext: r.nextBefore !== null };
        });
        return;
      }
      case 'roles': {
        const [p, e] = await Promise.all([getMemberProfile(services, actor, user.id), getEffectivePermissions(services, actor, user.id)]);
        const embed = infoEmbed('Rôles', p.roleIds.map((r) => `<@&${r}>`).join(' ') || 'Aucun rôle.');
        if (e.role) embed.addFields({ name: 'Rôle interne', value: e.role, inline: true }, { name: 'Permissions', value: e.grants.join(', ') || 'aucune' });
        await ctx.reply({ embeds: [embed] });
        return;
      }
      case 'notes': {
        const p = await getMemberProfile(services, actor, user.id);
        const lines = (p.notes ?? []).slice(0, 10).map((n) => `• \`${n.id}\` ${n.content} — <@${n.authorId}> ${ts(n.createdAt)}`);
        await ctx.reply({ embeds: [infoEmbed('Notes internes', lines.join('\n') || 'Aucune note.')] });
        return;
      }
      case 'note-add': {
        await addNote(services, actor, { targetId: user.id, content: i.options.getString('contenu', true) });
        await ctx.reply({ embeds: [successEmbed('Note ajoutée.')] });
        return;
      }
      case 'note-remove': {
        await deleteNote(services, actor, i.options.getString('note', true));
        await ctx.reply({ embeds: [successEmbed('Note supprimée.')] });
        return;
      }
      case 'tags': {
        const p = await getMemberProfile(services, actor, user.id);
        await ctx.reply({ embeds: [infoEmbed(`Étiquettes de ${user.username}`, (p.tags ?? []).map((t) => `\`${t}\``).join(' ') || 'Aucune étiquette.')] });
        return;
      }
      case 'tag-add':
      case 'tag-remove': {
        const tag = i.options.getString('etiquette', true);
        const tags = await (sub === 'tag-add' ? addTag : removeTag)(services, actor, { userId: user.id, tag });
        await ctx.reply({ embeds: [successEmbed(`Étiquettes : ${tags.join(', ') || 'aucune'}`)] });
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
