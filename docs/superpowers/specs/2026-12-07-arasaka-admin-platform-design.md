# Arasaka Admin Platform — Design

Date : 2026-12-07 · Statut : en attente d'approbation

## 1. Intention

Un seul outil pour administrer le serveur Discord **Arasaka** : un bot (slash commands) et un dashboard web qui partagent le même backend, les mêmes règles métier, les mêmes permissions et les mêmes données. Pas une démo : chaque écran et chaque commande est relié à une implémentation réelle.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Gérer membres, sanctions, rôles, salons, automod, anti-raid, logs, tickets, messages communautaires, configuration — depuis Discord et depuis le web.
- Permissions centralisées : une action interdite l'est partout (web, slash command, automod).
- Fiable, sécurisé, déployable sur un VPS Linux avec Docker Compose, documenté.

**Non-objectifs**
- Multi-serveurs / SaaS public, sharding, vérification d'intents Discord. Le schéma garde un `guildId` partout (coût faible, évolution possible) mais un seul serveur est supporté et testé.
- Messages privés de masse (jamais) ; les DM sont individuels, à l'initiative d'un membre du staff.

**Anti-objectifs (échec même si « ça marche »)**
- Boutons factices, fausses données présentées comme réelles, fonctions importantes en TODO.
- Logique dupliquée entre dashboard et slash commands.
- Une détection (anti-raid, automod) qui bannit sans règle explicitement activée.

## 3. Approches considérées

1. Trois processus (bot, API, web) + `core` : fidèle au brief, mais RPC interne bot↔API et Redis obligatoire.
2. **Choisie** — Deux processus : `server` (bot Discord + API Fastify + WebSocket) et `web` (Next.js), logique dans `packages/core`. Une seule source de vérité, pas de RPC, Redis facultatif. Contrepartie : redémarrer l'API redémarre le bot (acceptable pour un serveur).
3. Tout dans Next.js + bot : logique partagée fragile, tâches de fond mal adaptées. Écartée.

## 4. Architecture

Monorepo **pnpm** (Node 24, TypeScript `strict`).

```
Bot Arasaka/
├─ packages/
│  ├─ core/            # métier pur, sans dépendance à discord.js ni Fastify
│  │  ├─ prisma/       # schema.prisma + migrations
│  │  ├─ src/
│  │  │  ├─ permissions/   # clés de permission, rôles internes, moteur de décision
│  │  │  ├─ ports/         # interface DiscordGateway (ports & adapters)
│  │  │  ├─ services/      # members, moderation, sanctions, roles, channels,
│  │  │  │                 # automod, security, logging, tickets, messages,
│  │  │  │                 # config, access, scheduler, retention
│  │  │  ├─ events/        # bus d'événements interne (alimente WebSocket + logs)
│  │  │  └─ errors.ts      # erreurs typées (Forbidden, Hierarchy, Validation…)
│  │  └─ test/
│  └─ shared/          # types/DTO + schémas Zod partagés server ↔ web
├─ apps/
│  ├─ server/          # processus unique : discord.js v14 + Fastify + ws
│  │  └─ src/ discord/(client, commands, events, interactions, gateway-adapter)
│  │          api/(routes, auth, middleware, ws)  jobs/  main.ts
│  └─ web/             # Next.js (App Router) + Tailwind + shadcn/ui
├─ docker/ (Dockerfile.server, Dockerfile.web, caddy/Caddyfile)
├─ docker-compose.yml · docker-compose.dev.yml · .env.example
└─ docs/ (README, guides Discord, déploiement, sauvegarde, API, modules)
```

**Règle d'or** : toute action passe par un service du `core` appelé avec un `Actor` (`{ source: 'dashboard'|'discord'|'automod'|'system', discordUserId, … }`). Le service (1) vérifie la permission, (2) vérifie les contraintes Discord (hiérarchie, permissions du bot, cible protégée), (3) exécute via `DiscordGateway`, (4) écrit l'audit/les logs, (5) émet l'événement temps réel. Routes API et slash commands ne sont que des adaptateurs fins : validation d'entrée → service → mise en forme.

`DiscordGateway` est une interface ; `apps/server` fournit l'implémentation discord.js, les tests fournissent un faux. Cela rend les permissions testables sans Discord.

## 5. Authentification et permissions

- **Connexion** : Discord OAuth2 (scopes `identify guilds`), flux code + `state`, géré par l'API. Le token Discord du bot n'existe que côté `server`.
- **Sessions** : stockées en base, cookie `HttpOnly; Secure; SameSite=Lax`, ID aléatoire haché en base, expiration glissante (7 j) + durée absolue (30 j), rotation à la connexion, révocation individuelle (page « sessions » + déconnexion). CSRF : jeton double-submit sur toute requête mutante + vérification `Origin`. Le dashboard et l'API sont servis sous le même domaine (reverse proxy Caddy : `/api` → server).
- **Accès** : un utilisateur entre s'il est dans le serveur Arasaka **et** soit propriétaire/Administrateur Discord, soit a une entrée `DashboardAccess`. Les `OWNER_DISCORD_IDS` (env) sont Super Admins d'amorçage.
- **Rôles internes** (indépendants des rôles Discord) : Super Administrateur, Administrateur, Responsable modération, Modérateur, Support, Lecteur. Chacun = ensemble de permissions fines (`member.ban`, `member.kick`, `sanction.revert`, `config.write`, `automod.write`, `ticket.manage`, `access.manage`, …) ; les rôles par défaut sont modifiables sauf Super Admin ; chaque membre peut aussi avoir des surcharges.
- **Slash commands** : un mapping « rôle Discord → rôle interne » (configurable) donne aux commandes exactement les mêmes permissions que le dashboard. Commande sans mapping = refusée.
- **Garde-fous systématiques** : on ne peut agir que sur un membre dont le rôle le plus haut est strictement inférieur à celui de l'acteur *et* à celui du bot ; jamais sur le propriétaire, le bot ou soi-même ; l'escalade de privilèges (donner un rôle interne supérieur au sien) est refusée.
- **Actions groupées** : plafond (25 cibles), prévisualisation, jeton de confirmation à usage unique, audit par cible.

## 6. Modèle de données (Prisma / PostgreSQL)

`GuildConfig` (JSON validé par Zod par module + colonnes clés) · `User` · `Session` · `DashboardRole`, `DashboardAccess`, `DiscordRoleMapping` · `MemberProfile` (snapshot : arrivée, départ, dernière activité, notes) · `Sanction` (numéro de cas séquentiel, type, état, durée, expiration, modérateur, cible, motif, source, `revertedBy`) · `SanctionEvent` (historique des modifications) · `ModCase` (dossier de modération regroupant des sanctions d'un membre) · `StaffNote` · `AuditLog` (toute action sensible : acteur, source, cible, avant/après, IP/UA pour le web) · `LogEntry` (journal par catégorie, filtrable/exportable) · `MessageLog` (contenu des messages, **uniquement** si le module est activé ; rétention) · `AutomodRule`, `AutomodHit` · `SecurityEvent`, `ProtectionState` · `TempRole` · `Ticket`, `TicketCategory`, `TicketParticipant`, `TicketMessage`, `TicketTranscript`, `TicketRating` · `EmbedTemplate`, `ScheduledMessage`, `RolePanel`, `Poll`, `PollVote` · `ScheduledJob` (file de tâches durable) · `MemberSnapshot` (série temporelle pour les graphiques).

Migrations Prisma versionnées ; `prisma migrate deploy` au démarrage du conteneur.

## 7. Bot Discord

- **Intents** : `Guilds`, `GuildMembers`*, `GuildModeration`, `GuildMessages`, `MessageContent`*, `GuildVoiceStates`, `GuildPresences`* (optionnel, désactivé par défaut — nécessaire seulement pour « membres en ligne »). *Privilégiés : à activer dans le Developer Portal (inutile de vérification sous 100 serveurs). Pas d'intent DM : les DM sont envoyés, jamais lus.
- **Permissions du bot** : Manage Roles, Kick, Ban, Moderate Members, Manage Channels, Manage Messages, Manage Nicknames, Move Members, View Audit Log, Send/Embed/Read History, Manage Threads. Pas `Administrator`. Chaque permission est justifiée dans la doc.
- **Slash commands** : groupes `/user`, `/moderation`, `/role`, `/channel`, `/server`, `/staff`, `/bot` avec les sous-commandes listées dans le brief ; options typées (user, role, channel, durée parsée `10m/2h/7d`), embeds, boutons de confirmation et menus de sélection ; enregistrement déployé par script (`pnpm commands:deploy`) et au démarrage en dev (guild-scoped). Gestion des rate limits discord.js, erreurs mappées en réponses éphémères claires.
- **Événements** : arrivées/départs, bans/unbans, timeouts, changements de rôle/surnom, messages (suppression/édition), salons/rôles (création/suppression/modification, permissions via audit log), vocal, invitations → services `logging`, `security`, `automod`, `scheduler`.

## 8. Modules

- **Modération** : warn, timeout, kick, ban, unban, softban, purge, lock/unlock, slowmode, surnom, rôle, déconnexion vocale. Warns persistants (ID de cas, état, expiration optionnelle, max configurable, **paliers automatiques configurables**). Annulation lorsque techniquement possible (unban, retrait de timeout, retrait de rôle ; un kick/purge n'est pas annulable et l'UI le dit). Dossiers regroupant les sanctions d'un membre ; historique des modifications.
- **Automod** : spam, répétitions, mentions, liens, invitations, mots interdits (liste + regex sûres, avec garde-fou anti-ReDoS), flood, longueur, répétition de caractères, comptes suspects ; exemptions rôle/membre/salon ; actions combinables (supprimer, avertir, timeout, notifier le staff, ajouter au dossier) ; seuils/durées configurables ; **mode simulation** (journalise sans sanctionner).
- **Anti-raid** : arrivées massives, comptes récents, départs anormaux, vagues de mentions, créations anormales de salons/rôles, permissions suspectes ; niveaux de protection (Normal / Renforcé / Verrouillage d'urgence) ; par défaut **alerte seulement** — toute action automatique (kick/ban/lockdown) exige une règle explicitement activée ; journal des événements de sécurité.
- **Logs** : catégories, salon distinct par catégorie, page historique (recherche, filtres, export CSV/JSON limité aux données autorisées par les permissions).
- **Rôles** : liste, permissions, nb de membres, création/modification (couleur, affichage), détection de rôles dangereux (Administrator, Manage Guild, etc.), rôles auto à l'arrivée, rôles conditionnels, rôles temporaires (`TempRole` + job d'expiration), retrait automatique après délai. Jamais au-dessus de la hiérarchie du bot.
- **Tickets** : panneau Discord (boutons), catégories, attribution, participants, fermeture/réouverture, transcription HTML/texte stockée, historique, notifications staff, note de satisfaction facultative, permissions par catégorie ; consultation depuis le dashboard.
- **Messages** : créateur d'embeds visuel avec aperçu, édition de messages envoyés par le bot, annonces programmées (modifiables/désactivables/supprimables), bienvenue/départ, message à l'attribution d'un rôle, panneaux de rôles (boutons/menus), sondages.
- **Configuration** : page centralisée (salons, rôles staff, rôles auto, automod, anti-raid, durées par défaut, seuils, tickets, préférences, activation de chaque module), tout en base.

## 9. API, temps réel, tâches

- **API REST** Fastify : `/api/v1/...`, validation Zod sur chaque entrée, erreurs uniformes, OpenAPI généré depuis les schémas (documentation d'API), rate limiting par IP et par utilisateur, Helmet, CORS fermé.
- **Temps réel** : WebSocket authentifié par la session ; événements (arrivées/départs, sanctions, alertes sécurité, tickets, état du bot) poussés au dashboard selon les permissions.
- **Tâches** : table `ScheduledJob` interrogée avec `FOR UPDATE SKIP LOCKED` (expiration de timeouts/warns/rôles temporaires/bans temporaires, annonces, purge de rétention, snapshots de membres). Rattrapage au redémarrage. Redis non requis.
- **Logs techniques** : pino JSON structuré, niveau configurable, identifiant de requête.

## 10. Dashboard

Next.js (App Router), Tailwind, shadcn/ui, thème sombre sobre à identité Arasaka (noir/graphite, accent rouge discret, typographie technique), barre latérale avec les 13 sections demandées, recherche globale (⌘K) membres/sanctions/salons/rôles, tableaux avec pagination côté serveur, modales de confirmation (saisie du nom pour les actions destructrices), toasts, squelettes de chargement, états vides, responsive. Fiche membre soignée (avatar, bannière, rôles, sanctions, notes, tickets, actions rapides). Graphiques (Recharts) alimentés uniquement par des données réellement enregistrées (`MemberSnapshot`, `Sanction`) ; une donnée indisponible (ex. présence désactivée) est affichée comme telle, jamais inventée.

## 11. Sécurité et vie privée

Secrets uniquement en variables d'environnement, jamais dans le front ni le dépôt (`.env` ignoré, `.env.example` fourni) · Prisma paramétré (pas de SQL brut non échappé) · échappement React + CSP stricte (XSS), CSRF ci-dessus · audit de toute action sensible · DM individuels uniquement, avec limite de débit par modérateur · rétention configurable (`MessageLog` 30 j par défaut, journaux 180 j) + purge automatique · suppression des données personnelles d'un membre sur demande (endpoint + commande réservés aux admins, avec trace d'audit non nominative).

## 12. Tests et qualité

Vitest. (a) **Matrice de permissions** : pour chaque rôle interne × chaque action, autorisé/refusé attendu, y compris hiérarchie, cible protégée, escalade ; (b) tests unitaires des services avec faux `DiscordGateway` et PostgreSQL de test (Docker) ; (c) tests d'intégration de l'API (auth, CSRF, rate limit, refus 401/403) ; (d) tests d'enregistrement des slash commands (schéma valide) et des adaptateurs. `tsc --noEmit`, ESLint et tests en CI locale (`pnpm check`). À chaque phase : compilation, types, routes, commandes, permissions vérifiés avant de continuer.

## 13. Phasage

0. Socle : monorepo, Docker, Prisma, config/env, logs, auth OAuth2, sessions, moteur de permissions, `DiscordGateway`, squelette bot/API/web + tests de permissions.
1. Membres + modération + sanctions + dossiers + slash commands associés + pages web.
2. Logs/historique + configuration + rôles (dont automatiques/temporaires) + accès dashboard.
3. Automod + anti-raid/sécurité.
4. Tickets.
5. Embeds, annonces programmées, bienvenue/départ, panneaux de rôles, sondages.
6. Finition : documentation complète (README, Developer Portal, OAuth2, installation, dev, production, sauvegarde/restauration, permissions/intents), durcissement, passe de revue.

## 14. Décisions que j'ai prises (à corriger si besoin)

pnpm · Fastify · Zod · Vitest · Recharts · `ws` pour le temps réel · Caddy comme reverse proxy en production (HTTPS automatique) · interface en français · accent visuel rouge sobre · numérotation séquentielle des cas · présence (membres en ligne) désactivée par défaut · rétention par défaut 30 j / 180 j · plafond de 25 cibles pour les actions groupées · développement local avec PostgreSQL via Docker Compose.

## 15. Laissé au développeur

Détails d'UI, noms exacts des clés de permission, structure interne des services, choix des regex de détection par défaut, textes des embeds.
