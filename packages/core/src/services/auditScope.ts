import type { Prisma } from '@prisma/client';
import type { Actor } from '../actor';
import type { PermissionKey } from '../permissions';

/** Actions qui exposent des données internes du dossier : réservées à ceux qui peuvent lire ces données. */
const INTERNAL_ACTIONS: [string[], PermissionKey][] = [
  [['member.watch', 'member.trust', 'member.category', 'case.assign'], 'member.profile'],
  [['member.tag.add', 'member.tag.remove'], 'member.tags'],
];

/**
 * Filtre commun à toute vue du journal d'audit rattachée à un membre (fiche, chronologie, compteurs) :
 * - sans `audit.export` : uniquement ses propres actions (même règle que la recherche d'audit) ;
 * - les actions sur les données internes exigent la permission correspondante.
 */
export function visibleAuditWhere(grants: ReadonlySet<PermissionKey>, actor: Actor): Prisma.AuditLogWhereInput {
  const hidden = INTERNAL_ACTIONS.filter(([, perm]) => !grants.has(perm)).flatMap(([actions]) => actions);
  return {
    action: { notIn: ['permission.denied', 'sensitive.read', ...hidden] },
    ...(grants.has('audit.export') ? {} : { actorId: actor.discordUserId }),
  };
}
