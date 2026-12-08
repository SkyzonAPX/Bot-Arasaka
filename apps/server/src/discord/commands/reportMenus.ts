import { ApplicationCommandType, ContextMenuCommandBuilder, type RESTPostAPIContextMenuApplicationCommandsJSONBody } from 'discord.js';

export const REPORT_MESSAGE_MENU = 'Signaler ce message';
export const REPORT_USER_MENU = 'Signaler ce membre';

/**
 * Menus contextuels de signalement, ouverts à tous les membres (le signalement n'exige aucun droit de staff ;
 * les garde-fous sont dans `createReport`). Déployés avec les commandes par `pnpm commands:deploy`.
 */
export function reportMenusPayload(): RESTPostAPIContextMenuApplicationCommandsJSONBody[] {
  return [
    new ContextMenuCommandBuilder().setName(REPORT_MESSAGE_MENU).setType(ApplicationCommandType.Message).setDMPermission(false).toJSON(),
    new ContextMenuCommandBuilder().setName(REPORT_USER_MENU).setType(ApplicationCommandType.User).setDMPermission(false).toJSON(),
  ];
}
