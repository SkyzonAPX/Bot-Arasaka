import { AppError, ValidationError, setPanelSelection, toggleRole, type ServiceContext } from '@arasaka/core';
import { Events, MessageFlags, type Client } from 'discord.js';

/** Boutons (`rolepanel:<panneau>:<rôle>`) et menus (`rolepanel:<panneau>`) des panneaux de rôles. */
export function registerRolePanelComponents(client: Client, ctx: ServiceContext): void {
  client.on(Events.InteractionCreate, (i) => {
    if (!(i.isButton() || i.isStringSelectMenu()) || !i.customId.startsWith('rolepanel:')) return;
    const [, panelId, roleId] = i.customId.split(':');
    void (async () => {
      try {
        if (!panelId) throw new ValidationError('Composant invalide.');
        const { message } = i.isButton()
          ? await toggleRole(ctx, i.user.id, panelId, roleId ?? '')
          : await setPanelSelection(ctx, i.user.id, panelId, i.values);
        await i.reply({ content: message, flags: MessageFlags.Ephemeral });
      } catch (error) {
        const text = error instanceof AppError ? error.message : 'Une erreur est survenue.';
        if (!(error instanceof AppError)) ctx.logger.error({ err: error }, 'panneau de rôles');
        await i.reply({ content: text, flags: MessageFlags.Ephemeral }).catch(() => undefined);
      }
    })();
  });
}
