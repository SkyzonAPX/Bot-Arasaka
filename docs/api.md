# API REST

Base `/api/v1`, JSON, authentification par cookie de session + en-tête `x-csrf-token` sur POST/PUT/PATCH/DELETE. Erreurs : `{ "error": { "code", "message" } }`. WebSocket : `GET /api/v1/ws` (événements filtrés selon les permissions). Santé : `GET /api/v1/health` (public).

| Domaine | Routes |
|---|---|
| Session | `GET auth/login`, `POST auth/logout`, `GET me`, `GET/DELETE me/sessions[/:id]` |
| Accès | `GET access`, `PUT/DELETE access/mappings/:roleId`, `PUT/DELETE access/users/:userId` |
| Membres | `GET members`, `GET members/:id`, `POST members/:id/{warn,timeout,untimeout,kick,ban,unban,role,nickname,dm,voice-disconnect,note}`, `POST members/bulk/{prepare,execute}`, `DELETE notes/:noteId` |
| Sanctions | `GET sanctions[/:id]`, `POST sanctions/:id/revert`, `GET/POST cases` (filtres `status`, `assignee=me|none|<id>`), `POST cases/:id/{attach,close}`, `GET overview` |
| Fiche membre | `GET members` (curseur, filtres avancés), `GET members/export`, `PUT members/:id/{tags,category,trust,watch,roles}`, `PUT cases/:caseId/assignee`, `GET members/:id/{permissions,timeline,analytics,activity,voice,roles-history,nicknames}`, `GET members/:id/messages` (contenu conservé, `log.read`), `DELETE members/:id/messages/:messageId` et `POST members/:id/messages/purge` (`{durationMs, dryRun?}`, `message.purge`, 200 messages max par appel) |
| Audit / staff | `GET audit[/:id]`, `GET audit/export`, `GET audit/export-expired`, `GET staff/{activity,compare}`, `GET automations/events` |
| Journaux | `GET logs`, `GET logs/export` |
| Configuration | `GET config`, `GET config/export`, `POST config/import` (`{ bundle, dryRun }`), `PUT config/:module` (moderation, logging, bot, roles, automod, security, tickets, messages, automations, appearance) |
| Rôles | `GET/POST roles`, `PATCH/DELETE roles/:id`, `POST roles/:id/duplicate`, `PUT roles/:id/position` (`role.manage` ; suppression refusée si le rôle est géré, au-dessus du bot ou encore utilisé) |
| Salons | `GET/POST channels`, `PATCH/DELETE channels/:id`, `POST channels/:id/{lock,unlock,slowmode}`, `GET channels/:id/permissions`, `PUT/DELETE channels/:id/permissions/:targetId` (`channel.manage` ; suppression refusée pour un salon utilisé par le bot ou une catégorie non vide) |
| Listes | `GET discord/{roles,channels}` |
| Automod | `GET/POST automod/rules`, `PATCH/DELETE automod/rules/:id`, `POST automod/rules/:id/test`, `GET automod/hits` |
| Sécurité | `GET security`, `GET security/events`, `POST security/{level,lockdown,lockdown/lift}` |
| Tickets | `GET tickets[/:id]`, `POST tickets/:id/{assign,close,reopen,participants}`, `DELETE tickets/:id/participants/:userId`, `GET tickets/:id/transcript`, `POST tickets/panel`, `GET/POST ticket-categories`, `PATCH/DELETE ticket-categories/:id` |
| Messages | `POST/PUT messages`, `GET/POST messages/scheduled`, `PATCH/DELETE messages/scheduled/:id`, `GET/POST messages/templates`, `DELETE messages/templates/:id` |
| Panneaux / sondages | `GET/POST role-panels`, `DELETE role-panels/:id`, `GET/POST polls`, `POST polls/:id/close` |
| Commandes personnalisées | `GET/POST custom-commands`, `PUT/PATCH/DELETE custom-commands/:id` (`command.manage` ; type script : `command.script`). Chaque écriture republie les commandes slash sur Discord (`synced`/`syncError` dans la réponse) |
| Intelligence / analytique | `GET moderation/insights?days=`, `GET analytics?days=`, `GET search?q=` (sanctions, tickets), `GET notifications`, `POST notifications/seen` |
| Signalements / rapports | `GET reports?status=`, `POST reports/:id/resolve`, `POST reports/weekly/send` (rapport hebdomadaire, `audit.settings`) |
| Confidentialité | `POST privacy/members/:id/erase` |

Les schémas de requête sont dans `packages/shared/src` (Zod). Un document OpenAPI n'est pas généré : cette page et les schémas Zod font référence.
