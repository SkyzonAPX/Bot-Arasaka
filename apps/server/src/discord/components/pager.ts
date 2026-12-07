import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, type EmbedBuilder } from 'discord.js';
import type { CommandContext } from '../commands/registry';

const TIMEOUT_MS = 120_000;

export interface PagerPage {
  embed: EmbedBuilder;
  hasNext: boolean;
}

/**
 * Affiche une liste paginée : boutons Précédent / Suivant réservés à l'auteur de la commande,
 * boutons retirés après 2 minutes sans interaction. Les pages sont chargées à la demande.
 */
export async function paginate(ctx: CommandContext, load: (page: number) => Promise<PagerPage>): Promise<void> {
  let page = 0;
  let current = await load(page);
  const render = (p: PagerPage, n: number) => ({
    embeds: [p.embed.setFooter({ text: `Page ${n + 1}` })],
    components:
      n === 0 && !p.hasNext
        ? []
        : [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder().setCustomId('prev').setLabel('Précédent').setStyle(ButtonStyle.Secondary).setDisabled(n === 0),
              new ButtonBuilder().setCustomId('next').setLabel('Suivant').setStyle(ButtonStyle.Secondary).setDisabled(!p.hasNext),
            ),
          ],
  });
  const message = await ctx.interaction.editReply(render(current, page));
  if (page === 0 && !current.hasNext) return;
  for (;;) {
    try {
      const click = await message.awaitMessageComponent({
        componentType: ComponentType.Button,
        time: TIMEOUT_MS,
        filter: (i) => i.user.id === ctx.interaction.user.id,
      });
      await click.deferUpdate();
      page = Math.max(0, page + (click.customId === 'next' ? 1 : -1));
      current = await load(page);
      await ctx.interaction.editReply(render(current, page));
    } catch {
      await ctx.interaction.editReply({ components: [] }).catch(() => undefined);
      return;
    }
  }
}
