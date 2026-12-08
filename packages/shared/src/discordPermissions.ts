import { z } from 'zod';

export interface PermissionDef { key: string; label: string; hint?: string }
export interface PermissionGroup { id: string; label: string; permissions: PermissionDef[] }

/** Permissions Discord d'un rôle, regroupées comme dans l'application Discord (clés = noms discord.js). */
export const ROLE_PERMISSION_GROUPS: PermissionGroup[] = [
  { id: 'general', label: 'Général', permissions: [
    { key: 'ViewChannel', label: 'Voir les salons' },
    { key: 'ManageChannels', label: 'Gérer les salons' },
    { key: 'ManageRoles', label: 'Gérer les rôles' },
    { key: 'CreateGuildExpressions', label: 'Créer des expressions' },
    { key: 'ManageGuildExpressions', label: 'Gérer les expressions' },
    { key: 'ViewAuditLog', label: 'Voir les logs du serveur' },
    { key: 'ManageWebhooks', label: 'Gérer les webhooks' },
    { key: 'ManageGuild', label: 'Gérer le serveur' },
  ] },
  { id: 'members', label: 'Membres', permissions: [
    { key: 'CreateInstantInvite', label: 'Créer une invitation' },
    { key: 'ChangeNickname', label: 'Changer de pseudo' },
    { key: 'ManageNicknames', label: 'Gérer les pseudos' },
    { key: 'KickMembers', label: 'Expulser des membres' },
    { key: 'BanMembers', label: 'Bannir des membres' },
    { key: 'ModerateMembers', label: 'Exclure temporairement des membres' },
  ] },
  { id: 'text', label: 'Salons textuels', permissions: [
    { key: 'SendMessages', label: 'Envoyer des messages' },
    { key: 'SendMessagesInThreads', label: 'Envoyer des messages dans les fils' },
    { key: 'CreatePublicThreads', label: 'Créer des fils publics' },
    { key: 'CreatePrivateThreads', label: 'Créer des fils privés' },
    { key: 'EmbedLinks', label: 'Intégrer des liens' },
    { key: 'AttachFiles', label: 'Joindre des fichiers' },
    { key: 'AddReactions', label: 'Ajouter des réactions' },
    { key: 'UseExternalEmojis', label: 'Utiliser des émojis externes' },
    { key: 'UseExternalStickers', label: 'Utiliser des stickers externes' },
    { key: 'MentionEveryone', label: 'Mentionner @everyone, @here et tous les rôles' },
    { key: 'ManageMessages', label: 'Gérer les messages' },
    { key: 'ManageThreads', label: 'Gérer les fils' },
    { key: 'ReadMessageHistory', label: 'Voir les anciens messages' },
    { key: 'SendTTSMessages', label: 'Envoyer des messages TTS' },
    { key: 'UseApplicationCommands', label: 'Utiliser les commandes d’application' },
    { key: 'SendPolls', label: 'Créer des sondages' },
  ] },
  { id: 'voice', label: 'Salons vocaux', permissions: [
    { key: 'Connect', label: 'Se connecter' },
    { key: 'Speak', label: 'Parler' },
    { key: 'Stream', label: 'Vidéo / partage d’écran' },
    { key: 'UseVAD', label: 'Détection de la voix' },
    { key: 'PrioritySpeaker', label: 'Voix prioritaire' },
    { key: 'MuteMembers', label: 'Rendre muet des membres' },
    { key: 'DeafenMembers', label: 'Mettre en sourdine des membres' },
    { key: 'MoveMembers', label: 'Déplacer des membres' },
    { key: 'UseSoundboard', label: 'Utiliser la table de mixage' },
  ] },
  { id: 'advanced', label: 'Avancé', permissions: [
    { key: 'Administrator', label: 'Administrateur', hint: 'Contourne toutes les autres permissions.' },
  ] },
];

export const ROLE_PERMISSION_KEYS: string[] = ROLE_PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.key));

/** Permissions réglables par rôle sur un salon (surcharges) : volontairement sans permission de gestion ni de modération. */
export const CHANNEL_PERMISSION_DEFS: PermissionDef[] = [
  { key: 'ViewChannel', label: 'Voir le salon' },
  { key: 'SendMessages', label: 'Envoyer des messages' },
  { key: 'ReadMessageHistory', label: 'Voir les anciens messages' },
  { key: 'AddReactions', label: 'Ajouter des réactions' },
  { key: 'AttachFiles', label: 'Joindre des fichiers' },
  { key: 'EmbedLinks', label: 'Intégrer des liens' },
  { key: 'CreatePublicThreads', label: 'Créer des fils publics' },
  { key: 'Connect', label: 'Se connecter (vocal)' },
  { key: 'Speak', label: 'Parler (vocal)' },
  { key: 'Stream', label: 'Vidéo / partage d’écran (vocal)' },
  { key: 'UseVAD', label: 'Détection de la voix (vocal)' },
];
export const CHANNEL_PERMISSION_KEYS: string[] = CHANNEL_PERMISSION_DEFS.map((p) => p.key);

export const CHANNEL_KINDS = ['text', 'voice', 'category', 'forum', 'announcement'] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

const channelName = z.string().trim().min(1).max(100);
const snowflake = z.string().regex(/^\d{5,25}$/);

export const channelCreateBodySchema = z.object({
  name: channelName,
  type: z.enum(CHANNEL_KINDS),
  parentId: snowflake.nullable().optional(),
  topic: z.string().max(1024).optional(),
  nsfw: z.boolean().optional(),
});

export const channelEditBodySchema = z.object({
  name: channelName.optional(),
  topic: z.string().max(1024).optional(),
  nsfw: z.boolean().optional(),
  slowmodeSeconds: z.number().int().min(0).max(21600).optional(),
  parentId: snowflake.nullable().optional(),
  position: z.number().int().min(0).max(500).optional(),
  userLimit: z.number().int().min(0).max(99).optional(),
  bitrate: z.number().int().min(8000).max(384000).optional(),
});

export const roleDuplicateBodySchema = z.object({ name: z.string().trim().min(1).max(100).optional() });
export const rolePositionBodySchema = z.object({ position: z.number().int().min(1).max(500) });

export const channelOverwriteBodySchema = z.object({
  allow: z.array(z.string()).max(30).default([]),
  deny: z.array(z.string()).max(30).default([]),
});
