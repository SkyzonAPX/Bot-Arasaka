import { EmbedBuilder } from 'discord.js';

export const COLORS = { accent: 0xc8102e, success: 0x2fbf71, warning: 0xe5a50a, neutral: 0x2b2d31 } as const;

export function infoEmbed(title: string, description?: string): EmbedBuilder {
  const embed = new EmbedBuilder().setColor(COLORS.accent).setTitle(title);
  if (description) embed.setDescription(description);
  return embed;
}

export function successEmbed(description: string): EmbedBuilder {
  return new EmbedBuilder().setColor(COLORS.success).setDescription(`✅ ${description}`);
}

export function errorEmbed(description: string): EmbedBuilder {
  return new EmbedBuilder().setColor(COLORS.warning).setDescription(`⛔ ${description}`);
}
