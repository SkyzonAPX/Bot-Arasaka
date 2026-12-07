import {
  NotFoundError, ValidationError, assertCanActOn, ban, getSanctionByCase, kick, listSanctions, purge, revertSanction, softban, timeout, unban, untimeout, warn,
} from '@arasaka/core';
import { SlashCommandBuilder } from 'discord.js';
import { confirmAction } from '../components/confirm';
import { done, durationOption, readDuration, reasonOption, targetOption } from './helpers';
import { defineCommand } from './registry';
import { infoEmbed, successEmbed } from './responses';

const cancelled = { embeds: [infoEmbed('Action annulée.')], components: [] };

export const moderationCommand = defineCommand({
  data: new SlashCommandBuilder()
    .setName('moderation')
    .setDescription('Actions de modération')
    .addSubcommand((s) => s.setName('warn').setDescription('Avertit un membre').addUserOption(targetOption).addStringOption(reasonOption(true)))
    .addSubcommand((s) => s.setName('warnings').setDescription('Avertissements d’un membre').addUserOption(targetOption))
    .addSubcommand((s) =>
      s.setName('unwarn').setDescription('Annule une sanction par son numéro de cas').addIntegerOption((o) => o.setName('cas').setDescription('Numéro de cas').setRequired(true).setMinValue(1)).addStringOption(reasonOption(false)),
    )
    .addSubcommand((s) =>
      s.setName('timeout').setDescription('Exclut temporairement').addUserOption(targetOption).addStringOption(durationOption(true)).addStringOption(reasonOption(false)),
    )
    .addSubcommand((s) => s.setName('untimeout').setDescription('Lève une exclusion').addUserOption(targetOption).addStringOption(reasonOption(false)))
    .addSubcommand((s) => s.setName('kick').setDescription('Expulse un membre').addUserOption(targetOption).addStringOption(reasonOption(true)))
    .addSubcommand((s) =>
      s.setName('ban').setDescription('Bannit un membre').addUserOption(targetOption).addStringOption(reasonOption(true)).addStringOption((o) => o.setName('duree').setDescription('Durée (vide : définitif)')),
    )
    .addSubcommand((s) =>
      s.setName('unban').setDescription('Débannit un utilisateur').addUserOption(targetOption).addStringOption(reasonOption(false)),
    )
    .addSubcommand((s) => s.setName('softban').setDescription('Bannit puis débannit (purge les messages)').addUserOption(targetOption).addStringOption(reasonOption(true)))
    .addSubcommand((s) =>
      s
        .setName('purge')
        .setDescription('Supprime des messages du salon')
        .addIntegerOption((o) => o.setName('nombre').setDescription('1 à 100').setRequired(true).setMinValue(1).setMaxValue(100))
        .addUserOption((o) => o.setName('membre').setDescription('Limiter à un membre')),
    )
    .addSubcommand((s) => s.setName('history').setDescription('Dernières sanctions du serveur')),
  permission: {
    warn: 'member.warn',
    warnings: 'sanction.view',
    unwarn: 'sanction.revert',
    timeout: 'member.timeout',
    untimeout: 'member.timeout',
    kick: 'member.kick',
    ban: 'member.ban',
    unban: 'member.unban',
    softban: 'member.ban',
    purge: 'message.purge',
    history: 'sanction.view',
  },
  async run(ctx) {
    const i = ctx.interaction;
    const { services, actor } = ctx;
    const sub = ctx.subcommand.name;
    const reason = i.options.getString('motif') ?? undefined;
    const target = sub === 'purge' || sub === 'history' || sub === 'unwarn' ? null : i.options.getUser('membre', true);
    const withReason = reason ? { reason } : {};

    switch (sub) {
      case 'warn':
        await ctx.reply(done('Avertissement enregistré', await warn(services, actor, { targetId: target!.id, reason: reason! })));
        return;
      case 'warnings': {
        const page = await listSanctions(services, actor, { targetId: target!.id, type: 'WARN' }, { page: 0, pageSize: 15 });
        const lines = page.items.map((s) => `**#${s.caseNumber}** ${s.status} — ${s.reason ?? 'sans motif'}`);
        await ctx.reply({ embeds: [infoEmbed(`Avertissements (${page.total})`, lines.join('\n') || 'Aucun avertissement.')] });
        return;
      }
      case 'unwarn': {
        const s = await getSanctionByCase(services, actor, i.options.getInteger('cas', true));
        await revertSanction(services, actor, s.id, reason);
        await ctx.reply({ embeds: [successEmbed(`Cas n°${s.caseNumber} annulé.`)] });
        return;
      }
      case 'timeout': {
        const durationMs = readDuration(i);
        if (!durationMs) throw new ValidationError('Durée obligatoire.');
        await ctx.reply(done('Membre exclu temporairement', await timeout(services, actor, { targetId: target!.id, durationMs, ...withReason })));
        return;
      }
      case 'untimeout':
        await untimeout(services, actor, { targetId: target!.id, ...withReason });
        await ctx.reply({ embeds: [successEmbed('Exclusion levée.')] });
        return;
      case 'unban':
        await ctx.reply(done('Utilisateur débanni', await unban(services, actor, { targetId: target!.id, ...withReason })));
        return;
      case 'kick':
      case 'ban':
      case 'softban': {
        const durationMs = sub === 'ban' ? readDuration(i) : undefined;
        // Refus immédiat (hiérarchie) avant de demander une confirmation inutile.
        await assertCanActOn(services.gateway, actor.discordUserId, target!.id).catch((e: unknown) => {
          if (!(e instanceof NotFoundError && sub === 'ban')) throw e;
        });
        const ok = await confirmAction(ctx, `Confirmer : ${sub}`, `Cible : <@${target!.id}>\nMotif : ${reason}`);
        if (!ok) {
          await ctx.reply(cancelled);
          return;
        }
        const input = { targetId: target!.id, reason: reason! };
        const res =
          sub === 'kick' ? await kick(services, actor, input) : sub === 'softban' ? await softban(services, actor, input) : await ban(services, actor, { ...input, durationMs });
        await ctx.reply({ ...done('Action appliquée', res), components: [] });
        return;
      }
      case 'purge': {
        const count = i.options.getInteger('nombre', true);
        const user = i.options.getUser('membre');
        const ok = await confirmAction(ctx, 'Confirmer : purge', `${count} message(s) seront supprimés dans <#${i.channelId}>.`);
        if (!ok) {
          await ctx.reply(cancelled);
          return;
        }
        const res = await purge(services, actor, { channelId: i.channelId, count, ...(user ? { userId: user.id } : {}) });
        await ctx.reply({ embeds: [successEmbed(`${res.deleted ?? 0} message(s) supprimé(s).`)], components: [] });
        return;
      }
      default: {
        const page = await listSanctions(services, actor, {}, { page: 0, pageSize: 10 });
        const lines = page.items.map((s) => `**#${s.caseNumber}** ${s.type} <@${s.targetId}> — ${s.reason ?? 'sans motif'}`);
        await ctx.reply({ embeds: [infoEmbed('Dernières sanctions', lines.join('\n') || 'Aucune sanction.')] });
      }
    }
  },
});
