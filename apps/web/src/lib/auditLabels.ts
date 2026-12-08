import { Activity, Bot, FileClock, Gavel, KeyRound, LifeBuoy, LogIn, MessageSquareText, ScrollText, ShieldAlert, ShieldCheck, StickyNote, UserCog, Users, type LucideIcon } from 'lucide-react';

/** Libellé lisible d'un code d'action d'audit ; retombe sur le code brut s'il est inconnu. */
const LABELS: Record<string, string> = {
  'moderation.warn': 'Avertissement', 'moderation.timeout': 'Exclusion temporaire', 'moderation.untimeout': 'Fin d’exclusion', 'moderation.kick': 'Expulsion',
  'moderation.ban': 'Bannissement', 'moderation.unban': 'Débannissement', 'moderation.softban': 'Softban', 'moderation.purge': 'Purge de messages',
  'moderation.nickname': 'Changement de pseudonyme', 'moderation.role.add': 'Rôle ajouté', 'moderation.role.remove': 'Rôle retiré', 'moderation.voice': 'Déconnexion vocale',
  'moderation.dm': 'Message privé', 'moderation.threshold': 'Seuil de sanctions',
  'sanction.create': 'Sanction créée', 'sanction.revert': 'Sanction annulée',
  'member.note.add': 'Note ajoutée', 'member.note.delete': 'Note supprimée', 'member.tag.add': 'Étiquette ajoutée', 'member.tag.remove': 'Étiquette retirée',
  'member.role.add': 'Rôle ajouté', 'member.role.remove': 'Rôle retiré', 'member.category': 'Catégorie modifiée', 'member.trust': 'Niveau de confiance', 'member.watch': 'Surveillance modifiée',
  'members.export': 'Export des membres', 'audit.export': 'Export de l’audit', 'logs.export': 'Export des logs',
  'access.grant': 'Accès accordé', 'access.revoke': 'Accès retiré', 'access.mapping': 'Correspondance de rôle',
  'auth.login': 'Connexion', 'auth.logout': 'Déconnexion', 'auth.denied': 'Connexion refusée', 'permission.denied': 'Permission refusée',
  'security.level': 'Niveau de sécurité', 'security.lockdown': 'Verrouillage d’urgence', 'security.lockdown.lift': 'Fin du verrouillage',
  'automod.rule.create': 'Règle créée', 'automod.rule.update': 'Règle modifiée', 'automod.rule.delete': 'Règle supprimée', 'automation.run': 'Automatisation exécutée', 'report.weekly': 'Rapport hebdomadaire publié',
  'bulk.prepare': 'Action groupée préparée', 'bulk.execute': 'Action groupée exécutée',
  'case.open': 'Dossier ouvert', 'case.close': 'Dossier clos', 'case.assign': 'Dossier assigné', 'case.attach': 'Pièce jointe au dossier',
  'role.create': 'Rôle créé', 'role.edit': 'Rôle modifié',
  'message.send': 'Message envoyé', 'message.edit': 'Message modifié', 'message.schedule': 'Message programmé', 'privacy.erase': 'Effacement de données', 'sensitive.read': 'Lecture sensible',
  'ticket.open': 'Ticket ouvert', 'ticket.close': 'Ticket fermé', 'ticket.reopen': 'Ticket rouvert', 'ticket.assign': 'Ticket assigné',
};

export function actionLabel(action: string): string {
  return LABELS[action] ?? action;
}

const ICONS: [string, LucideIcon][] = [
  ['moderation.', Gavel], ['sanction.', ShieldAlert], ['member.note', StickyNote], ['member', Users], ['access.', KeyRound], ['auth.', LogIn], ['permission.', ShieldAlert],
  ['security.', ShieldCheck], ['automod', Bot], ['automation', Bot], ['role', UserCog], ['message', MessageSquareText], ['ticket', LifeBuoy], ['audit', ScrollText], ['logs', FileClock], ['case.', Gavel],
];
export function actionIcon(action: string): LucideIcon {
  return ICONS.find(([prefix]) => action.startsWith(prefix))?.[1] ?? Activity;
}

export const SOURCE_LABELS: Record<string, string> = { dashboard: 'Dashboard', discord: 'Discord', automod: 'Automodération', system: 'Système', external: 'Externe' };
export const OUTCOME_LABELS: Record<string, string> = { success: 'Réussi', denied: 'Refusé', failed: 'Échec' };
