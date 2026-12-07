import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType } from 'discord.js';
import type { CommandContext } from '../commands/registry';
import { COLORS } from '../commands/responses';

const TIMEOUT_MS = 30_000;

/**
 * Demande une confirmation par bouton à l'auteur de la commande. Rien n'est exécuté avant le clic ;
 * sans réponse sous 30 s, l'action est annulée.
 */
export async function confirmAction(ctx: CommandContext, title: string, details: string): Promise<boolean> {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('confirm').setLabel('Confirmer').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('cancel').setLabel('Annuler').setStyle(ButtonStyle.Secondary),
  );
  const message = (await ctx.interaction.editReply({
    embeds: [{ title, description: `${details}\n\nConfirmez dans les 30 secondes.`, color: COLORS.warning }],
    components: [row],
  }));
  try {
    const click = await message.awaitMessageComponent({
      componentType: ComponentType.Button,
      time: TIMEOUT_MS,
      filter: (i) => i.user.id === ctx.interaction.user.id,
    });
    await click.deferUpdate();
    return click.customId === 'confirm';
  } catch {
    return false;
  } finally {
    await ctx.interaction.editReply({ components: [] }).catch(() => undefined);
  }
}
