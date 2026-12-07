/** Permissions Discord qui donnent un pouvoir étendu : l'attribution d'un rôle qui en porte exige `role.manage`. */
export const DANGEROUS_DISCORD_PERMISSIONS = [
  'Administrator',
  'ManageGuild',
  'ManageRoles',
  'ManageChannels',
  'ManageWebhooks',
  'BanMembers',
  'KickMembers',
  'ModerateMembers',
  'MentionEveryone',
] as const;

export function dangerousPermissions(permissions: readonly string[]): string[] {
  const dangerous = new Set<string>(DANGEROUS_DISCORD_PERMISSIONS);
  return permissions.filter((p) => dangerous.has(p));
}
