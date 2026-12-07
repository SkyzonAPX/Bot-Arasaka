# Gestion des membres, activité et audit

## Ce qui est enregistré
| Donnée | Contenu | Jamais enregistré |
|---|---|---|
| Messages | date, salon, identifiant, longueur, type (création/édition/suppression), pièces jointes (nombre) | **le texte du message** (sauf option « conserver le contenu », voir Configuration) |
| Vocal | entrées, sorties, changements de salon, sessions et durées | l'audio |
| Rôles / pseudonymes | ajout, retrait, ancien et nouveau pseudonyme | — |
| Présence | statut (en ligne, absent…) affiché à l'instant | le texte d'activité (jeu, musique) |
| Staff | étiquettes, catégorie, niveau de confiance, surveillance, notes internes | — |

Chaque donnée porte une **origine** : `discord` (observée), `inferred` (déduite, ex. session vocale fermée au redémarrage), `staff` ou `system`. Le bot n'observe que depuis son installation : **rien n'est reconstitué rétroactivement**, et l'interface l'indique (« le bot n'observe que depuis le … »).

## Visibilité (permissions)
| Permission | Donne accès à |
|---|---|
| `activity.read` | onglets Activité, Historique, Messages, Vocal ; filtres d'activité |
| `activity.export` | export CSV des membres et des statistiques |
| `member.tags` | étiquettes (y compris en actions groupées) |
| `member.profile` | catégorie, niveau de confiance, surveillance (et leur historique dans l'audit et la chronologie) |
| `member.note` | notes internes (lecture d'une note ou du profil interne = entrée d'audit `sensitive.read`, dédoublonnée 5 min) |
| `audit.read` / `audit.export` | journal d'audit (chacun ne voit que ses propres actions sans `audit.export`) |
| `audit.settings` | adresses IP et navigateurs dans l'audit ; configuration des automatisations |
| `staff.stats` | page « Activité du staff » et `/staff activity` |

Un accès refusé masque l'onglet ou la colonne : le serveur renvoie `null`, jamais une valeur partielle.

## Audit
Journal **append-only** : des déclencheurs PostgreSQL refusent toute modification ou suppression (seule la purge de rétention, via une session de maintenance, y déroge). Chaque entrée porte auteur, cible, action, origine (`dashboard`, `discord`, `automod`, `system`, `external`), résultat, ancienne et nouvelle valeur, motif, identifiant de corrélation et de commande. Les statistiques du staff comptent des **actions enregistrées**, pas la qualité du travail, et excluent les entrées techniques (refus de permission, lectures sensibles, exports…).

## Automatisations
Alertes et annotations uniquement : **aucune ne sanctionne**. Toutes sont désactivées et en simulation par défaut (page Configuration, permission `audit.settings`). En simulation, la règle journalise ce qu'elle ferait sans rien envoyer.

## Rétention (page Configuration → Journalisation)
| Réglage | Défaut | Portée |
|---|---|---|
| `activityRetentionDays` | 90 | événements détaillés (messages, vocal, rôles, pseudonymes, activité) |
| `aggregateRetentionDays` | 730 | agrégats horaires de messages |
| `auditRetentionDays` | 730 | journal d'audit et événements d'automatisation |

La purge quotidienne applique ces durées. `GET /api/v1/audit/export-expired` (ou le bouton de la page Audit) exporte en JSONL les entrées d'audit qui seraient purgées, pour les archiver avant.

## Effacement (RGPD)
`/privacy erase` ou `POST /api/v1/privacy/members/:id/erase` : les identifiants des événements d'activité sont remplacés par un hachage, les pseudonymes, étiquettes, agrégats et notes sont supprimés, la fiche interne est réinitialisée, les valeurs et motifs de l'audit sont effacés. Les sanctions restent sous l'identifiant haché.

## Commandes slash
`/user` (info, profile, activity, timeline, history, sanctions, warnings, logs, analytics, messages-stats, voice-history, roles, notes, note-add, note-remove, tags, tag-add, tag-remove, rename), `/audit` (user, staff, search, recent, export), `/staff` (info, activity, statistics, history, compare, permissions). La catégorie, le niveau de confiance, la surveillance, le remplacement groupé des rôles et l'assignation de dossiers sont disponibles dans le tableau de bord uniquement. Les mêmes services que le tableau de bord : mêmes permissions, même hiérarchie, mêmes entrées d'audit.
