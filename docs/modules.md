# Modules

| Module | Tableau de bord | Commandes | Activation par défaut |
|---|---|---|---|
| Membres | Membres, fiche membre, actions groupées (≤ 25, confirmation à jeton) | `/user` | actif |
| Modération | Modération, Sanctions, dossiers | `/mod` | actif |
| Automodération | Automod (règles, **mode simulation**, test d'une règle) | — | règles en simulation |
| Anti-raid | Sécurité (niveaux, verrouillage d'urgence réversible) | — | **alerte seule**, aucune action automatique |
| Journaux | Journaux, export CSV/JSON | — | actif ; contenu des messages désactivé |
| Rôles et salons | Rôles, Salons (verrouiller, mode lent), rôles d'arrivée / temporaires | `/role`, `/channel` | — |
| Tickets | Tickets, catégories, panneau, transcription | boutons du panneau | désactivé |
| Messages | Embeds, annonces programmées, bienvenue/départ, panneaux de rôles, sondages | boutons | désactivé |
| Configuration | Configuration (par module) | `/server configuration` (lecture) | — |
| Accès | Accès, Mon compte | `/staff` | — |
| Confidentialité | — | `/privacy erase` | Admin+ |

Les mentions de masse (`@everyone`, `@here`, rôles) ne sont jamais autorisées dans les messages envoyés par le bot.

## Pilotage quotidien (ajouts)

- **Intelligence de modération** (`/moderation/insights`, `sanction.view`) : récidivistes, score de risque 0–100, action suggérée (barème d'escalade, jamais exécutée automatiquement), tendance et charge par modérateur. Les sanctions annulées sont ignorées.
- **Analytique** (`/analytics`, `activity.read`) : messages, membres actifs, arrivées/départs, vocal et sanctions, comparés à la période précédente de même durée ; pics horaires et hebdomadaires (UTC), salons les plus actifs. Compteurs agrégés, aucun contenu de message.
- **Dossiers** (`/cases`, `sanction.view`) : liste filtrable par statut et responsable, assignation (`sanction.revert`) et fermeture (`member.warn`).
- **Notifications** (cloche du bandeau) : alertes de sécurité (warning/critical, 7 jours) et tickets ouverts sans responsable, filtrés par permission ; l'état « lu » est enregistré par utilisateur (`User.notificationsSeenAt`).
- **Recherche Ctrl+K** : en plus des membres, cas par numéro (`#12`), motif ou identifiant de membre, tickets par numéro ou sujet (selon `sanction.view` / `ticket.read`). Recherche par sous-chaîne sans index dédié : adaptée à des dizaines de milliers de lignes ; au-delà, prévoir un index `pg_trgm`.
- **Vues enregistrées** (audit, membres) : filtres nommés stockés dans le navigateur, par utilisateur (non synchronisés entre appareils).
- **Règles personnalisées** (Configuration → Automatisations) : « N sanctions de types X sur M jours → alerte ou ouverture de dossier », désactivées et en simulation par défaut, jamais de sanction automatique.
- **Signalements** (`/reports`, `sanction.view`) : tout membre peut signaler un membre ou un message via le menu contextuel Discord (« Signaler ce message » / « Signaler ce membre ») ; formulaire de motif, 5 signalements par heure et par membre, pas d'auto-signalement ni de signalement de bot, pas de doublon ouvert. Seuls des identifiants et le motif sont conservés (jamais le contenu du message). Clôture par le staff (`member.warn`). Les menus sont déployés par `pnpm commands:deploy`.
- **Sauvegarde de configuration** (Configuration) : export JSON de tous les modules, import avec aperçu des modules modifiés ; l'import valide tout avant d'écrire quoi que ce soit.
- **Motifs prédéfinis** : liste dans la configuration de modération, proposée en autocomplétion sur le champ « motif ».

