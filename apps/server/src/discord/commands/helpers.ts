import { ValidationError, type ActionResult } from '@arasaka/core';
import type { ChatInputCommandInteraction } from 'discord.js';
import { parseDuration } from './duration';
import { successEmbed } from './responses';

export const targetOption = (o: import('discord.js').SlashCommandUserOption) =>
  o.setName('membre').setDescription('Le membre concerné').setRequired(true);

export const reasonOption = (required: boolean) => (o: import('discord.js').SlashCommandStringOption) =>
  o.setName('motif').setDescription('Motif (visible dans l’historique)').setRequired(required).setMaxLength(512).setAutocomplete(true);

export const durationOption = (required: boolean) => (o: import('discord.js').SlashCommandStringOption) =>
  o.setName('duree').setDescription('Durée : 30m, 2h, 7d, 1w…').setRequired(required);

export function readDuration(i: ChatInputCommandInteraction, name = 'duree'): number | undefined {
  const raw = i.options.getString(name);
  return raw ? parseDuration(raw) : undefined;
}

export function requireInteger(value: number | null, label: string): number {
  if (value === null || !Number.isInteger(value)) throw new ValidationError(`${label} invalide.`);
  return value;
}

export function actionSummary(label: string, result: ActionResult): string {
  const parts = [label];
  if (result.sanction) parts.push(`Cas n°${result.sanction.caseNumber}`);
  if (result.dmDelivered === false) parts.push('message privé non délivré');
  if (result.autoSanction) parts.push(`sanction automatique appliquée (cas n°${result.autoSanction.caseNumber})`);
  return parts.join(' — ');
}

export const done = (label: string, result: ActionResult) => ({ embeds: [successEmbed(actionSummary(label, result))] });
