import { AppError, close, openTicket, rate, recordTicketMessage, type ServiceContext } from '@arasaka/core';
import { Events, MessageFlags, type ButtonInteraction, type Client } from 'discord.js';

/** Boutons de tickets (`ticket:<action>:…`) et conservation des messages des salons de tickets. */
export function registerTicketEvents(client: Client, ctx: ServiceContext): void {
  client.on(Events.MessageCreate, (m) => {
    if (m.guildId !== ctx.guildId || !m.content) return;
    recordTicketMessage(ctx, { channelId: m.channelId, messageId: m.id, authorId: m.author.id, authorName: m.author.username, content: m.content, isBot: m.author.bot }).catch((error: unknown) =>
      ctx.logger.error({ err: error }, 'enregistrement du message de ticket en échec'),
    );
  });

  client.on(Events.InteractionCreate, (interaction) => {
    if (!interaction.isButton() || !interaction.customId.startsWith('ticket:')) return;
    handleButton(interaction, ctx).catch((error: unknown) => ctx.logger.error({ err: error }, 'bouton de ticket en échec'));
  });
}

async function handleButton(i: ButtonInteraction, ctx: ServiceContext): Promise<void> {
  const [, action, id, extra] = i.customId.split(':');
  const reply = (content: string) => i.reply({ content, flags: MessageFlags.Ephemeral });
  try {
    if (!id) return void (await reply('Bouton invalide.'));
    if (action === 'open') {
      const { channelId } = await openTicket(ctx, i.user.id, id);
      await reply(`Votre ticket est ouvert : <#${channelId}>`);
    } else if (action === 'close') {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      await close(ctx, { source: 'discord', discordUserId: i.user.id }, id);
      await i.editReply('Ticket fermé.').catch(() => undefined);
    } else if (action === 'rate') {
      await rate(ctx, id, i.user.id, Number(extra));
      await reply('Merci pour votre avis !');
    }
  } catch (error) {
    const message = error instanceof AppError ? error.message : 'Une erreur est survenue.';
    if (!(error instanceof AppError)) ctx.logger.error({ err: error }, 'bouton de ticket');
    if (i.deferred || i.replied) await i.editReply(message).catch(() => undefined);
    else await reply(message).catch(() => undefined);
  }
}
