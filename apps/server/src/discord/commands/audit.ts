import { exportAudit, searchAudit, type AuditFilter } from '@arasaka/core';
import { SlashCommandBuilder } from 'discord.js';
import { paginate } from '../components/pager';
import { tsFull } from './format';
import { defineCommand } from './registry';
import { infoEmbed } from './responses';

const PAGE = 10;

export const auditCommand = defineCommand({
  data: new SlashCommandBuilder()
    .setName('audit')
    .setDescription('Journal d’audit administratif')
    .addSubcommand((s) => s.setName('user').setDescription('Actions du staff visant un membre').addUserOption((o) => o.setName('membre').setDescription('Membre concerné').setRequired(true)))
    .addSubcommand((s) => s.setName('staff').setDescription('Actions d’un membre du staff').addUserOption((o) => o.setName('membre').setDescription('Membre du staff').setRequired(true)))
    .addSubcommand((s) => s.setName('search').setDescription('Recherche libre').addStringOption((o) => o.setName('texte').setDescription('Action, motif, identifiant…').setRequired(true).setMaxLength(100)))
    .addSubcommand((s) => s.setName('recent').setDescription('Dernières entrées'))
    .addSubcommand((s) => s.setName('export').setDescription('Exporte le journal (CSV)').addStringOption((o) => o.setName('texte').setDescription('Filtre texte (facultatif)').setMaxLength(100))),
  permission: { user: 'audit.read', staff: 'audit.read', search: 'audit.read', recent: 'audit.read', export: 'audit.export' },
  async run(ctx) {
    const { services, actor, interaction: i } = ctx;
    const sub = ctx.subcommand.name;
    const filter: AuditFilter = {};
    if (sub === 'user') filter.targetId = i.options.getUser('membre', true).id;
    if (sub === 'staff') filter.actorId = i.options.getUser('membre', true).id;
    if (sub === 'search') filter.q = i.options.getString('texte', true);

    if (sub === 'export') {
      const q = i.options.getString('texte');
      const out = await exportAudit(services, actor, q ? { q } : {}, 'csv');
      await ctx.reply({ content: 'Export du journal d’audit (cette action est elle-même journalisée).', files: [{ attachment: Buffer.from(out.body, 'utf8'), name: out.filename }] });
      return;
    }
    const cursors: (string | undefined)[] = [undefined];
    await paginate(ctx, async (page) => {
      const r = await searchAudit(services, actor, { ...filter, limit: PAGE, ...(cursors[page] ? { cursor: cursors[page] } : {}) });
      cursors[page + 1] = r.nextCursor ?? undefined;
      const lines = r.items.map((e) => `${tsFull(e.at)} **${e.code}** <@${e.actorId}>${e.targetId && /^\d+$/.test(e.targetId) ? ` → <@${e.targetId}>` : ''}${e.outcome !== 'success' ? ` (${e.outcome})` : ''}${e.reason ? ` — ${e.reason}` : ''}`);
      return { embed: infoEmbed('Journal d’audit', lines.join('\n') || 'Aucune entrée.'), hasNext: r.nextCursor !== null };
    });
  },
});
