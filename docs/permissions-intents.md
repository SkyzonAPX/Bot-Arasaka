# Permissions, rôles internes et intents

## Rôles internes (indépendants des rôles Discord)
| Rôle | Niveau | Principales permissions |
|---|---|---|
| Super Administrateur | 100 | tout (désigné par `OWNER_DISCORD_IDS` ou attribué par un Super Admin) |
| Administrateur | 80 | tout, mais ne peut gérer que des accès inférieurs au sien |
| Responsable modération | 60 | bannir/débannir, rôles, salons, automod, export des journaux, tickets (gestion) |
| Modérateur | 40 | avertir, timeout, expulser, notes, purge, pseudo, DM, lecture |
| Support | 20 | lecture membres/sanctions, notes, DM, tickets |
| Lecteur | 10 | lecture seule |

Les permissions fines (`member.ban`, `ticket.manage`, `messages.manage`, `access.manage`…) sont définies dans `packages/core/src/permissions/`. Chaque service vérifie la permission **et** la hiérarchie : on ne peut agir ni sur un supérieur ou égal, ni sur le propriétaire, ni sur le bot ; le bot refuse aussi toute action au-dessus de son propre rôle.

## Attribution des accès
Page **Accès** : mapper un rôle Discord → rôle interne, ou accorder/retirer un accès individuel. On ne peut attribuer qu'un rôle strictement inférieur au sien. Chaque changement est audité.

## Intents Gateway
Voir [discord-developer-portal.md](discord-developer-portal.md) : *Server Members* et *Message Content* (privilégiés), plus `Guilds`, `GuildModeration`, `GuildMessages`, `GuildVoiceStates` (non privilégiés). *Presence* (privilégié) activé par défaut, désactivable avec `ENABLE_PRESENCE_INTENT=false`.

## Données personnelles
Contenu de messages conservé 30 jours, journaux 180 jours, activité détaillée 90 jours, audit 730 jours (réglables). Détail, permissions et vie privée : [user-data.md](user-data.md). Effacement d'un membre : `/privacy erase` ou `POST /api/v1/privacy/members/:id/erase` (permission `access.manage`) ; les sanctions restent sous un identifiant haché.
