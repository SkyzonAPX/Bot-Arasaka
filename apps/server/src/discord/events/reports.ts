import { AppError, createReport, REPORT_REASON_MAX, type ServiceContext } from '@arasaka/core';
import {
  ActionRowBuilder, Events, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle, type Client, type ModalSubmitInteraction,
} from 'discord.js';
import { REPORT_MESSAGE_MENU, REPORT_USER_MENU } from '../commands/reportMenus';

const PREFIX = 'report';

/** Identifiants portés par le customId du formulaire : `report:user:<userId>` ou `report:msg:<userId>:<channelId>:<messageId>`. */
export function parseReportId(customId: string): { targetId: string; channelId?: string; messageId?: string } | null {
  const [prefix, kind, targetId, channelId, messageId] = customId.split(':');
  if (prefix !== PREFIX || !targetId || !/^\d{5,25}$/.test(targetId)) return null;
  if (kind === 'user') return { targetId };
  if (kind === 'msg' && channelId && messageId && /^\d{5,25}$/.test(channelId) && /^\d{5,25}$/.test(messageId)) return { targetId, channelId, messageId };
  return null;
}

function modal(customId: string, title: string): ModalBuilder {
  return new ModalBuilder().setCustomId(customId).setTitle(title).addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder().setCustomId('reason').setLabel('Motif du signalement').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(REPORT_REASON_MAX),
    ),
  );
}

/** Signalements de membres et de messages par les membres : menu contextuel, formulaire de motif, enregistrement. */
export function registerReportEvents(client: Client, ctx: ServiceContext): void {
  client.on(Events.InteractionCreate, (i) => {
    void (async () => {
      try {
        if (i.guildId !== ctx.guildId) return;
        if (i.isMessageContextMenuCommand() && i.commandName === REPORT_MESSAGE_MENU) {
          const m = i.targetMessage;
          if (m.author.bot || m.author.id === i.user.id) {
            await i.reply({ content: 'Ce message ne peut pas être signalé.', flags: MessageFlags.Ephemeral });
            return;
          }
          await i.showModal(modal(`${PREFIX}:msg:${m.author.id}:${m.channelId}:${m.id}`, 'Signaler ce message'));
        } else if (i.isUserContextMenuCommand() && i.commandName === REPORT_USER_MENU) {
          if (i.targetUser.bot || i.targetUser.id === i.user.id) {
            await i.reply({ content: 'Ce membre ne peut pas être signalé.', flags: MessageFlags.Ephemeral });
            return;
          }
          await i.showModal(modal(`${PREFIX}:user:${i.targetUser.id}`, 'Signaler ce membre'));
        } else if (i.isModalSubmit() && i.customId.startsWith(`${PREFIX}:`)) {
          await submit(i, ctx);
        }
      } catch (error) {
        ctx.logger.error({ err: error }, 'signalement en échec');
      }
    })();
  });
}

async function submit(i: ModalSubmitInteraction, ctx: ServiceContext): Promise<void> {
  const target = parseReportId(i.customId);
  if (!target) {
    await i.reply({ content: 'Formulaire invalide.', flags: MessageFlags.Ephemeral });
    return;
  }
  try {
    const { number } = await createReport(ctx, { reporterId: i.user.id, ...target, reason: i.fields.getTextInputValue('reason') });
    await i.reply({ content: `Merci : votre signalement n°${number} a été transmis à l’équipe de modération.`, flags: MessageFlags.Ephemeral });
  } catch (error) {
    if (!(error instanceof AppError)) ctx.logger.error({ err: error }, 'enregistrement du signalement');
    await i.reply({ content: error instanceof AppError ? error.message : 'Une erreur est survenue.', flags: MessageFlags.Ephemeral });
  }
}
