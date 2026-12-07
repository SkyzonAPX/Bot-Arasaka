import { AppError, vote, type ServiceContext } from '@arasaka/core';
import { Events, MessageFlags, type Client } from 'discord.js';

/** Boutons de vote (`poll:<sondage>:<option>`). */
export function registerPollComponents(client: Client, ctx: ServiceContext): void {
  client.on(Events.InteractionCreate, (i) => {
    if (!i.isButton() || !i.customId.startsWith('poll:')) return;
    const [, pollId, option] = i.customId.split(':');
    void (async () => {
      try {
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        const { message } = await vote(ctx, pollId ?? '', i.user.id, Number(option));
        await i.editReply(message);
      } catch (error) {
        const text = error instanceof AppError ? error.message : 'Une erreur est survenue.';
        if (!(error instanceof AppError)) ctx.logger.error({ err: error }, 'vote de sondage');
        await i.editReply(text).catch(() => undefined);
      }
    })();
  });
}
