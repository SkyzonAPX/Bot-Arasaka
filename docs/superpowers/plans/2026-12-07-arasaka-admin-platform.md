# Arasaka Admin Platform Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Une plateforme d'administration du serveur Discord Arasaka : bot (slash commands) + dashboard web partageant un même backend, mêmes permissions et mêmes données.

**Architecture:** Monorepo pnpm. `packages/core` contient tout le métier derrière un port `DiscordGateway`. `apps/server` est un processus unique (discord.js + Fastify + WebSocket) qui n'est qu'un adaptateur fin autour des services. `apps/web` (Next.js) ne parle qu'à l'API. Toute action passe par un service avec un `Actor`.

**Tech Stack:** Node 24, TypeScript strict, discord.js v14, Fastify, Zod, Prisma + PostgreSQL, pino, Vitest, Next.js (App Router), Tailwind, shadcn/ui, Recharts, `ws`, Docker Compose, Caddy.

**Spec:** `docs/superpowers/specs/2026-12-07-arasaka-admin-platform-design.md`

## Global Constraints

- Node 24, pnpm workspaces, TypeScript `strict: true` (+ `noUncheckedIndexedAccess`) dans tous les paquets.
- Un seul serveur Discord supporté ; `guildId` présent dans toutes les tables et tous les services.
- `core` ne dépend ni de discord.js ni de Fastify ni de Next.js ; Discord n'est atteint que via `DiscordGateway`.
- Toute action passe par un service du `core` avec un `Actor { source: 'dashboard'|'discord'|'automod'|'system'; discordUserId: string }` ; routes et commandes ne contiennent aucune règle métier.
- Hiérarchie : on n'agit que sur une cible dont le rôle le plus haut est **strictement inférieur** à celui de l'acteur et à celui du bot ; jamais sur le propriétaire, le bot, soi-même.
- Sessions : cookie `HttpOnly; Secure; SameSite=Lax`, ID aléatoire haché en base, expiration glissante 7 j, absolue 30 j ; CSRF double-submit + vérification `Origin` sur toute requête mutante.
- Actions groupées : plafond 25 cibles, jeton de confirmation à usage unique.
- Intents : `Guilds`, `GuildMembers`, `GuildModeration`, `GuildMessages`, `MessageContent`, `GuildVoiceStates` ; `GuildPresences` seulement si activé (défaut : désactivé). Aucun intent DM.
- Permissions du bot : Manage Roles, Kick, Ban, Moderate Members, Manage Channels, Manage Messages, Manage Nicknames, Move Members, View Audit Log, Send/Embed/Read History, Manage Threads. Jamais `Administrator`.
- DM : strictement individuels, limités en débit par modérateur.
- Rétention par défaut : `MessageLog` 30 j, journaux 180 j ; messages enregistrés uniquement si le module est activé.
- Anti-raid/automod : alerte seulement par défaut ; aucune sanction automatique sans règle explicitement activée.
- Aucun secret dans le dépôt ni dans le front ; tout en variables d'environnement ; `.env.example` fourni.
- Interface et messages en français ; thème sombre, accent rouge sobre.
- Aucune donnée inventée affichée comme réelle ; donnée indisponible = état « indisponible » explicite.
- Chaque tâche finit avec `pnpm check` (`tsc --noEmit` + ESLint + Vitest) au vert avant commit.

## Review Focus

1. Cible au rang égal à l'acteur (même rôle le plus haut) : refusée, y compris via bulk et slash command.
2. Échec de l'API Discord au milieu d'une action (membre parti, permission manquante) : aucune sanction enregistrée comme « active », erreur claire à l'utilisateur.
3. DM fermés lors d'un warn/ban : la sanction est enregistrée, l'échec du DM est noté, pas d'erreur fatale.
4. Timeout demandé > 28 jours (maximum Discord) ou durée invalide (`0`, `-5m`, `abc`) : refus explicite, pas de troncature silencieuse.
5. Jeton de confirmation groupé rejoué ou expiré ; tâche planifiée (ban/rôle temporaire) arrivée à échéance pendant que le bot était arrêté : le jeton est refusé, la tâche est rattrapée au démarrage.

---

# Phase 0 — Socle

### Task 1: Monorepo, outillage, dépôt Git

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.js`, `vitest.workspace.ts`, `.gitignore`, `.env.example`, `.editorconfig`
- Create: `packages/core/{package.json,tsconfig.json}`, `packages/shared/{package.json,tsconfig.json}`, `apps/server/{package.json,tsconfig.json}` (squelettes vides avec `src/index.ts`)

**Interfaces:**
- Produces: scripts racine `pnpm check`, `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm dev`; alias de paquets `@arasaka/core`, `@arasaka/shared`.

- [ ] **Step 1:** `git init`, `.gitignore` (node_modules, .env, dist, .next, coverage). Écrire un test trivial `packages/core/test/smoke.test.ts` (`expect(1+1).toBe(2)`).
- [ ] **Step 2:** Run `pnpm check` — FAIL (paquets absents).
- [ ] **Step 3:** Créer workspace, tsconfig strict partagé, ESLint (typescript-eslint, `no-floating-promises`), Vitest workspace, `.env.example` listant `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_GUILD_ID`, `DATABASE_URL`, `SESSION_SECRET`, `PUBLIC_URL`, `OWNER_DISCORD_IDS`, `LOG_LEVEL`, `ENABLE_PRESENCE_INTENT` (sans valeurs réelles).
- [ ] **Step 4:** Run `pnpm check` — PASS.
- [ ] **Step 5:** Commit `chore: monorepo scaffold`.

### Task 2: Base de données — schéma socle et migration initiale

**Files:**
- Create: `packages/core/prisma/schema.prisma`, `packages/core/src/db.ts`, `docker-compose.dev.yml`, `packages/core/test/helpers/testDb.ts`
- Test: `packages/core/test/db.test.ts`

**Interfaces:**
- Produces: `getPrisma(): PrismaClient` ; `createTestDb(): Promise<{ prisma: PrismaClient; reset(): Promise<void>; close(): Promise<void> }>` (schéma isolé par worker).
- Modèles : `GuildConfig`, `User`, `Session`, `DashboardRole`, `DashboardAccess`, `DiscordRoleMapping`, `MemberProfile`, `Sanction` (`caseNumber` séquentiel par guilde, `type`, `status`, `expiresAt`, `moderatorId`, `targetId`, `reason`, `source`, `caseId?`), `SanctionEvent`, `ModCase`, `StaffNote`, `AuditLog`, `LogEntry`, `ScheduledJob`, `MemberSnapshot`.

- [ ] **Step 1:** Test : insérer deux `Sanction` dans la même guilde → `caseNumber` 1 puis 2 ; autre guilde → 1 ; `AuditLog` enregistre acteur/source/avant/après.
- [ ] **Step 2:** Run `pnpm --filter @arasaka/core test db` — FAIL.
- [ ] **Step 3:** Écrire le schéma, `prisma migrate dev --name init`, `docker-compose.dev.yml` (postgres:16), helper de test, fonction `nextCaseNumber(tx, guildId)` en transaction (verrou sur `GuildConfig`).
- [ ] **Step 4:** Run le test — PASS ; `pnpm check`.
- [ ] **Step 5:** Commit `feat(core): initial schema and migration`.

### Task 3: Configuration d'environnement et logs techniques

**Files:**
- Create: `packages/core/src/env.ts`, `packages/core/src/logger.ts`
- Test: `packages/core/test/env.test.ts`

**Interfaces:**
- Produces: `loadEnv(source: Record<string,string|undefined>): Env` (Zod ; lève avec la liste des variables manquantes sans afficher leurs valeurs) ; `createLogger(level): pino.Logger` avec redaction de `token|secret|authorization|cookie`.

- [ ] **Step 1:** Tests : variable manquante → erreur nommant `DISCORD_TOKEN` ; `SESSION_SECRET` < 32 caractères refusé ; `OWNER_DISCORD_IDS="1,2"` → `['1','2']` ; le logger ne sort jamais le token (`logger.info({ token: 'abc' })` → `[Redacted]`).
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat(core): env validation and structured logger`.

### Task 4: Moteur de permissions

**Files:**
- Create: `packages/core/src/permissions/{keys.ts,roles.ts,engine.ts,index.ts}`
- Test: `packages/core/test/permissions/matrix.test.ts`

**Interfaces:**
- Produces: `type PermissionKey` (union littérale : `member.view`, `member.note`, `member.role`, `member.nickname`, `member.dm`, `member.warn`, `member.timeout`, `member.kick`, `member.ban`, `member.unban`, `sanction.view`, `sanction.revert`, `message.purge`, `channel.manage`, `role.manage`, `automod.read|write`, `security.read|write|lockdown`, `log.read|export`, `ticket.read|manage`, `config.read|write`, `access.manage`, `messages.manage`, `bot.settings`) ; `DEFAULT_ROLES: Record<InternalRoleName, ReadonlySet<PermissionKey>>` ; `can(grants: ReadonlySet<PermissionKey>, key: PermissionKey): boolean` ; `resolveGrants(role: InternalRoleName, overrides?: { grant: PermissionKey[]; deny: PermissionKey[] }): Set<PermissionKey>`.

- [ ] **Step 1:** Test matrice : pour chaque rôle (Super Administrateur, Administrateur, Responsable modération, Modérateur, Support, Lecteur) × chaque clé, table attendue explicite ; Lecteur n'a que des `*.view|read` ; Modérateur n'a pas `member.ban` ni `config.write` ; `deny` l'emporte sur `grant` ; clé inconnue → refusée.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat(core): permission engine and default roles`.

### Task 5: Port Discord, garde de hiérarchie, faux gateway

**Files:**
- Create: `packages/core/src/ports/discordGateway.ts`, `packages/core/src/guards/targetGuard.ts`, `packages/core/src/errors.ts`, `packages/core/test/fakes/FakeGateway.ts`
- Test: `packages/core/test/guards/targetGuard.test.ts`

**Interfaces:**
- Produces: interface `DiscordGateway` (méthodes : `getMember`, `listMembers`, `banMember`, `unbanMember`, `kickMember`, `timeoutMember`, `addRole`, `removeRole`, `setNickname`, `disconnectVoice`, `purgeMessages`, `setChannelLock`, `setSlowmode`, `sendDm`, `sendMessage`, `editMessage`, `createRole`, `editRole`, `listRoles`, `listChannels`, `getBotMember`, `getGuild`) ; `FakeGateway` en mémoire configurable (rôles, hiérarchie, échecs injectables) ; `assertCanActOn(gw, actorId, targetId): Promise<void>` ; erreurs typées `ForbiddenError`, `HierarchyError`, `ValidationError`, `DiscordFailureError`, `NotFoundError`.

- [ ] **Step 1:** Tests `assertCanActOn` : cible plus haute → `HierarchyError` ; **rang égal → `HierarchyError`** ; cible = propriétaire / bot / soi-même → refus ; cible plus haute que le bot mais plus basse que l'acteur → refus ; cible inférieure aux deux → OK ; membre absent → `NotFoundError`.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat(core): discord gateway port and hierarchy guard`.

### Task 6: Actor, audit, bus d'événements, contexte de service

**Files:**
- Create: `packages/core/src/actor.ts`, `packages/core/src/services/audit.ts`, `packages/core/src/events/bus.ts`, `packages/core/src/context.ts`
- Test: `packages/core/test/services/audit.test.ts`, `packages/core/test/events/bus.test.ts`

**Interfaces:**
- Produces: `type Actor`, `interface ServiceContext { prisma; gateway: DiscordGateway; bus: EventBus; logger; guildId: string; now(): Date }`, `requirePermission(ctx, actor, key): Promise<void>` (charge les droits de l'acteur, lève `ForbiddenError` + écrit un audit « refus ») ; `audit(ctx, entry: { actor; action: string; targetId?; before?; after?; meta? }): Promise<void>` ; `EventBus.emit<T extends AppEvent>(e: T)` / `.on(type, handler)` ; `type AppEvent` union typée.

- [ ] **Step 1:** Tests : un refus de permission écrit une ligne `AuditLog` avec `outcome='denied'` ; un handler qui lève n'empêche pas les autres ; `audit` ne persiste jamais de token.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat(core): actor, audit log, event bus`.

### Task 7: API Fastify, OAuth2 Discord, sessions, CSRF

**Files:**
- Create: `apps/server/src/api/{app.ts,plugins/security.ts,plugins/errors.ts,plugins/requestId.ts,auth/oauth.ts,auth/sessions.ts,auth/csrf.ts,routes/auth.ts,routes/me.ts}`
- Test: `apps/server/test/api/auth.test.ts`, `apps/server/test/api/csrf.test.ts`

**Interfaces:**
- Consumes: `ServiceContext`, `loadEnv`.
- Produces: `buildApp(deps): FastifyInstance` ; routes `GET /api/v1/auth/login`, `GET /api/v1/auth/callback`, `POST /api/v1/auth/logout`, `GET /api/v1/me`, `GET|DELETE /api/v1/me/sessions[/:id]` ; hook `requireSession` posant `req.session` ; `createSession(prisma, userId): { cookieValue; expiresAt }`, `verifySession(prisma, cookieValue)`, `revokeSession(prisma, id)`.

- [ ] **Step 1:** Tests (OAuth Discord simulé par un faux fournisseur injecté) : callback avec `state` invalide → 400 ; utilisateur absent du serveur → 403 ; route protégée sans cookie → 401 ; POST sans jeton CSRF → 403 ; POST avec mauvais `Origin` → 403 ; session expirée (absolue 30 j, inactivité 7 j) → 401 ; logout révoque (la requête suivante → 401) ; le cookie a `HttpOnly`, `SameSite=Lax` ; 100 requêtes rapides sur `/auth/callback` → 429 ; erreur interne → corps générique sans stack.
- [ ] **Step 2–4:** FAIL → implémenter (helmet, `@fastify/rate-limit`, `@fastify/cookie`, ID de session aléatoire 32 octets stocké haché SHA-256) → PASS.
- [ ] **Step 5:** Commit `feat(server): oauth2 login, sessions, csrf, security middleware`.

### Task 8: Contrôle d'accès au dashboard

**Files:**
- Create: `packages/core/src/services/access.ts`, `apps/server/src/api/routes/access.ts`
- Test: `packages/core/test/services/access.test.ts`, `apps/server/test/api/access.test.ts`

**Interfaces:**
- Produces: `resolveAccess(ctx, discordUserId): Promise<{ allowed: boolean; role: InternalRoleName | null; grants: ReadonlySet<PermissionKey> }>` (ordre : `OWNER_DISCORD_IDS` → Super Admin ; `DashboardAccess` explicite ; mapping rôle Discord → rôle interne ; propriétaire/Administrateur Discord → Administrateur ; sinon refus) ; `grantAccess(ctx, actor, { userId, role, overrides? })`, `revokeAccess(ctx, actor, userId)`, `setRoleMapping(ctx, actor, { discordRoleId, role })`, `listAccess(ctx, actor)`.

- [ ] **Step 1:** Tests : membre sans accès → `allowed=false` ; Modérateur ne peut pas `grantAccess` (403) ; Administrateur ne peut pas donner Super Administrateur (escalade) ; on ne peut pas se retirer le dernier Super Admin ; mapping de rôle Discord donne les mêmes grants au slash et au web.
- [ ] **Step 2–4:** FAIL → implémenter → PASS ; intégrer `resolveAccess` dans le callback de l'Task 7.
- [ ] **Step 5:** Commit `feat: dashboard access control and role mapping`.

### Task 9: Adaptateur discord.js, framework de commandes, `/bot`

**Files:**
- Create: `apps/server/src/discord/{client.ts,gatewayAdapter.ts,commands/registry.ts,commands/context.ts,commands/duration.ts,commands/responses.ts,commands/bot.ts,events/index.ts}`, `apps/server/src/scripts/deployCommands.ts`, `apps/server/src/main.ts`
- Test: `apps/server/test/discord/duration.test.ts`, `apps/server/test/discord/registry.test.ts`

**Interfaces:**
- Produces: `parseDuration(input: string): number` (ms ; accepte `30s|10m|2h|7d|1w` ; lève `ValidationError` sinon) ; `defineCommand({ data: SlashCommandBuilder; permission: PermissionKey | null; run(ctx: CommandContext): Promise<void> })` ; `CommandContext { interaction; actor; services; reply(embed); confirm(...) }` ; `buildCommandPayload(): RESTPostAPIApplicationCommandsJSONBody[]` ; `DiscordJsGateway implements DiscordGateway` ; commandes `/bot status|information|ping`.

- [ ] **Step 1:** Tests : `parseDuration('10m')===600000`, `'0'`, `'-5m'`, `'abc'`, `''` → `ValidationError` ; `buildCommandPayload()` valide (noms ≤ 32, descriptions ≤ 100, ≤ 25 sous-commandes, pas de doublons) ; une commande dont l'utilisateur n'a pas la permission répond éphémère « permission refusée » sans exécuter `run` (via faux interaction).
- [ ] **Step 2–4:** FAIL → implémenter, gestion d'erreurs globale (`ForbiddenError`→message clair, erreurs inconnues→ log + message générique) → PASS ; `main.ts` démarre client + API.
- [ ] **Step 5:** Commit `feat(server): discord client, command framework, /bot`.

### Task 10: Squelette du dashboard Next.js

**Files:**
- Create: `apps/web/**` (App Router, Tailwind, shadcn/ui), `apps/web/src/lib/api.ts`, `apps/web/src/components/{Sidebar,Topbar,CommandPalette,EmptyState,DataTable,ConfirmDialog,Toaster}.tsx`, `apps/web/src/app/(auth)/login/page.tsx`, `apps/web/src/app/(app)/layout.tsx`
- Test: `apps/web/test/api.test.ts`

**Interfaces:**
- Consumes: routes `/api/v1/auth/*`, `/api/v1/me`.
- Produces: `apiFetch<T>(path, init?): Promise<T>` (ajoute le jeton CSRF, mappe 401 → redirection login, erreurs → `ApiError`) ; barre latérale avec les 13 sections (pages non encore implémentées absentes de la navigation tant qu'elles n'existent pas) ; `<ConfirmDialog requireText?>`.

- [ ] **Step 1:** Test : `apiFetch` ajoute `x-csrf-token` aux POST, lève `ApiError` avec le message serveur, redirige sur 401.
- [ ] **Step 2–4:** FAIL → implémenter, login Discord, layout responsive, thème sombre, proxy `/api` vers le serveur en dev (rewrites) → PASS ; `pnpm --filter web build` OK.
- [ ] **Step 5:** Commit `feat(web): dashboard shell, auth, design system`.

### Task 11: Temps réel et planificateur de tâches

**Files:**
- Create: `packages/core/src/services/scheduler.ts`, `apps/server/src/api/ws.ts`, `apps/server/src/jobs/runner.ts`
- Test: `packages/core/test/services/scheduler.test.ts`, `apps/server/test/api/ws.test.ts`

**Interfaces:**
- Produces: `schedule(ctx, { type: string; runAt: Date; payload: unknown; dedupeKey?: string }): Promise<void>` ; `registerJobHandler(type, (ctx, payload) => Promise<void>)` ; `runDueJobs(ctx): Promise<number>` (`FOR UPDATE SKIP LOCKED`, retries avec backoff, `status` `done|failed`) ; WebSocket `/api/v1/ws` : authentifié par session, filtre les événements selon les grants.

- [ ] **Step 1:** Tests : job échu exécuté une fois même avec deux runners concurrents ; **job échu pendant l'arrêt exécuté au démarrage** ; `dedupeKey` n'insère pas de doublon ; échec → réessayé puis `failed` ; WS sans cookie → refusé ; un Lecteur ne reçoit pas les événements `security.*`.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat: scheduler and realtime websocket`.

---

# Phase 1 — Membres, modération, sanctions

### Task 12: Service des sanctions, warns, dossiers

**Files:**
- Create: `packages/core/src/services/sanctions.ts`, `packages/core/src/services/cases.ts`
- Test: `packages/core/test/services/sanctions.test.ts`

**Interfaces:**
- Produces: `createSanction(ctx, actor, input: { targetId; type: SanctionType; reason?; durationMs?; caseId? }): Promise<Sanction>` ; `revertSanction(ctx, actor, id, reason?): Promise<Sanction>` (lève `ValidationError` si type non annulable : kick, purge) ; `listSanctions(ctx, actor, filter: SanctionFilter, page): Promise<Page<Sanction>>` (filtres : membre, modérateur, type, plage de dates, motif, statut) ; `deleteWarning`, `applyWarnThresholds(ctx, targetId)` (paliers configurables) ; `expireSanctions(ctx)` (job). `openCase / attachToCase / listCases`.

- [ ] **Step 1:** Tests : warns au seuil → sanction automatique configurée (timeout) créée avec `source='automod'` ; warn expiré passe `expired` et ne compte plus ; `revertSanction` d'un kick → `ValidationError` ; chaque modification écrit un `SanctionEvent` ; filtres combinés renvoient le bon sous-ensemble ; Lecteur ne peut pas créer (403).
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat(core): sanctions, warnings, mod cases`.

### Task 13: Actions de modération (Discord)

**Files:**
- Create: `packages/core/src/services/moderation.ts`
- Test: `packages/core/test/services/moderation.test.ts`

**Interfaces:**
- Consumes: `assertCanActOn`, `createSanction`, `schedule`, `DiscordGateway`.
- Produces: `warn`, `timeout`, `untimeout`, `kick`, `ban`, `unban`, `softban`, `purge`, `lockChannel`, `unlockChannel`, `setSlowmode`, `setNickname`, `addRole`, `removeRole`, `disconnectVoice`, `sendDirectMessage` — chacune `(ctx, actor, input) => Promise<ActionResult>` ; `ActionResult { sanction?: Sanction; dmDelivered?: boolean }`. Règles : motif obligatoire pour ban/kick/softban ; `timeout` ≤ 28 jours ; `purge` 1–100 messages ≤ 14 jours ; ban temporaire → `schedule('unban')`.

- [ ] **Step 1:** Tests pour chaque action : refus sans permission ; refus hiérarchique (**rang égal inclus**) ; **échec du gateway → aucune sanction `active` créée** (transaction/compensation) ; **DM fermé → sanction enregistrée, `dmDelivered=false`** ; timeout 29 j, `0`, négatif → `ValidationError` ; ban sans motif → `ValidationError` ; softban = ban + unban + sanction typée ; ban temporaire planifie l'unban ; purge 101 → `ValidationError` ; DM au-delà de la limite par modérateur → refus.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat(core): moderation actions`.

### Task 14: Membres, notes, actions groupées, synchronisation

**Files:**
- Create: `packages/core/src/services/members.ts`, `packages/core/src/services/bulk.ts`, `apps/server/src/discord/events/members.ts`, `apps/server/src/jobs/snapshots.ts`
- Migration: ajouts éventuels à `MemberProfile`
- Test: `packages/core/test/services/members.test.ts`, `packages/core/test/services/bulk.test.ts`

**Interfaces:**
- Produces: `listMembers(ctx, actor, { query?; roleId?; status?; sort; page }): Promise<Page<MemberView>>` ; `getMemberProfile(ctx, actor, id): Promise<MemberProfileView>` (infos Discord, sanctions, warns, notes, actions, tickets) ; `addNote`, `deleteNote` ; `prepareBulk(ctx, actor, { action; targetIds; params }): Promise<{ token; preview }>` et `executeBulk(ctx, actor, token): Promise<BulkResult>` ; sync des arrivées/départs, `MemberSnapshot` horaire.

- [ ] **Step 1:** Tests : recherche par nom et par ID ; tri par date d'arrivée ; bulk > 25 → `ValidationError` ; **jeton rejoué → refusé ; jeton expiré (>5 min) → refusé ; jeton d'un autre acteur → refusé** ; bulk applique la garde de hiérarchie par cible et renvoie les échecs par cible sans interrompre les autres ; notes visibles uniquement avec `member.note`/`member.view`.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat(core): members, notes, bulk actions, sync`.

### Task 15: Routes API membres, modération, sanctions

**Files:**
- Create: `apps/server/src/api/routes/{members,moderation,sanctions,cases,overview}.ts`
- Test: `apps/server/test/api/moderation.test.ts`

**Interfaces:**
- Produces: `GET /api/v1/members`, `GET /api/v1/members/:id`, `POST /api/v1/members/:id/{warn,timeout,untimeout,kick,ban,unban,role,nickname,dm,note}`, `POST /api/v1/members/bulk/{prepare,execute}`, `GET /api/v1/sanctions`, `POST /api/v1/sanctions/:id/revert`, `GET|POST /api/v1/cases`, `GET /api/v1/overview` (stats réelles). Schémas Zod dans `packages/shared`.

- [ ] **Step 1:** Tests d'intégration (faux gateway) : Lecteur → 403 sur chaque POST ; Modérateur → 403 sur `ban` ; Modérateur OK sur `warn` ; corps invalide → 400 avec détails Zod ; sans CSRF → 403 ; actions écrites dans `AuditLog` avec `source='dashboard'`.
- [ ] **Step 2–4:** FAIL → implémenter (routes minces appelant les services) → PASS.
- [ ] **Step 5:** Commit `feat(server): members, moderation, sanctions api`.

### Task 16: Slash commands membres et modération

**Files:**
- Create: `apps/server/src/discord/commands/{user.ts,moderation.ts,role.ts,channel.ts,server.ts,staff.ts}`, `apps/server/src/discord/components/confirm.ts`
- Test: `apps/server/test/discord/commands.test.ts`

**Interfaces:**
- Produces: toutes les sous-commandes listées dans le brief (`/user info|profile|history|roles|note|notes|rename|message`, `/moderation warn|warnings|unwarn|timeout|untimeout|kick|ban|unban|softban|purge|history`, `/role add|remove|info|members`, `/channel lock|unlock|slowmode|info`, `/server info|stats|configuration`, `/staff info|activity|permissions`) ; embeds + boutons de confirmation pour kick/ban/softban/purge.

- [ ] **Step 1:** Tests via faux interaction : chaque commande appelle le même service que la route correspondante (spy) ; `/moderation ban` sans permission → refus éphémère ; cible de rang égal → message de hiérarchie ; ban demande confirmation (bouton) et n'exécute rien avant ; durée invalide → message d'erreur ; `buildCommandPayload()` reste valide.
- [ ] **Step 2–4:** FAIL → implémenter → PASS ; exécuter `pnpm commands:deploy` contre le serveur Discord quand les identifiants existent (sinon valider seulement le payload).
- [ ] **Step 5:** Commit `feat(server): slash commands for members and moderation`.

### Task 17: Pages web — vue d'ensemble, membres, modération, sanctions

**Files:**
- Create: `apps/web/src/app/(app)/{page.tsx,members/page.tsx,members/[id]/page.tsx,moderation/page.tsx,sanctions/page.tsx}`, `apps/web/src/components/{MemberCard,MemberActions,SanctionTable,StatsCharts,BulkBar}.tsx`
- Test: `apps/web/test/members.test.tsx`

**Interfaces:**
- Consumes: routes de la Task 15 ; événements WS.

- [ ] **Step 1:** Tests composants : le bouton « Bannir » est absent/désactivé sans la permission renvoyée par `/me` ; la sélection multiple affiche la barre d'actions groupées et exige confirmation ; état vide ; état « indisponible » pour la présence désactivée.
- [ ] **Step 2–4:** FAIL → implémenter (fiche membre avec avatar, bannière, rôles, sanctions, notes, tickets, actions rapides ; graphiques Recharts alimentés par `MemberSnapshot`/`Sanction`) → PASS ; `pnpm --filter web build`.
- [ ] **Step 5:** Vérification manuelle dans le navigateur (golden path + un refus de permission) ; commit `feat(web): overview, members, moderation, sanctions pages`.

---

# Phase 2 — Logs, configuration, rôles, accès

### Task 18: Logs et historique

**Files:**
- Create: `packages/core/src/services/logging.ts`, `apps/server/src/discord/events/{messages,guildChanges,voice}.ts`, `apps/server/src/api/routes/logs.ts`, `apps/web/src/app/(app)/logs/page.tsx`
- Migration: `MessageLog`
- Test: `packages/core/test/services/logging.test.ts`

**Interfaces:**
- Produces: `recordLog(ctx, { category: LogCategory; ...})` (écrit en base et envoie dans le salon configuré pour la catégorie) ; `searchLogs(ctx, actor, filter, page)` ; `exportLogs(ctx, actor, filter, format: 'csv'|'json')` (nécessite `log.export`) ; catégories : arrivée, départ, ban, unban, timeout, warn, surnom, rôles membre, messages supprimés/modifiés, salons, rôles serveur, permissions, actions modérateur, anti-raid, automatiques.

- [ ] **Step 1:** Tests : module messages désactivé → aucun `MessageLog` ; salon exempté ignoré ; catégorie sans salon configuré → base seulement ; export sans `log.export` → 403 ; les champs CSV commençant par `= + - @` sont préfixés (injection de formules) ; contenu des messages absent de l'export pour qui n'a pas `log.read`.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat: logging and history`.

### Task 19: Configuration du serveur et du bot

**Files:**
- Create: `packages/shared/src/config.ts` (schémas Zod par module), `packages/core/src/services/config.ts`, `apps/server/src/api/routes/config.ts`, `apps/web/src/app/(app)/config/page.tsx`, `apps/web/src/app/(app)/settings/page.tsx`
- Test: `packages/core/test/services/config.test.ts`

**Interfaces:**
- Produces: `getConfig(ctx, actor): Promise<GuildConfigDto>` ; `updateConfig(ctx, actor, module: ModuleName, patch: unknown): Promise<GuildConfigDto>` (validation Zod du module, audit avant/après, `bus.emit('config.changed')`) ; modules activables : moderation, automod, security, logging, tickets, messages, roles.

- [ ] **Step 1:** Tests : patch invalide → `ValidationError` ; salon/rôle inexistant sur Discord → `ValidationError` ; module désactivé → les services concernés refusent proprement ; changement audité avec avant/après ; Modérateur → 403 en écriture ; la présence (`enablePresence`) est `false` par défaut.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat: guild configuration`.

### Task 20: Rôles, rôles automatiques et temporaires, salons

**Files:**
- Create: `packages/core/src/services/{roles,channels}.ts`, `apps/server/src/api/routes/{roles,channels}.ts`, `apps/web/src/app/(app)/{roles,channels}/page.tsx`
- Migration: `TempRole`
- Test: `packages/core/test/services/roles.test.ts`

**Interfaces:**
- Produces: `listRoles`, `createRole`, `editRole` (refus si le rôle est ≥ au rôle le plus haut du bot ou de l'acteur) ; `dangerousPermissions(role): string[]` ; `assignTempRole(ctx, actor, { targetId; roleId; durationMs })` (planifie le retrait) ; `applyJoinRoles(ctx, memberId)` ; `removeAfterDelay` ; commandes déjà couvertes en Task 16.

- [ ] **Step 1:** Tests : création d'un rôle avec `Administrator` par un non-Super-Admin → refus ; édition d'un rôle au-dessus du bot → `HierarchyError` ; rôle temporaire retiré à l'échéance (et **rattrapé après arrêt**) ; rôle déjà retiré manuellement → job sans erreur ; détection : `Administrator`, `ManageGuild`, `ManageRoles`, `BanMembers`, `MentionEveryone` signalés.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat: roles, temp roles, channels`.

### Task 21: Gestion des accès et sessions (web)

**Files:**
- Create: `apps/web/src/app/(app)/access/page.tsx`, `apps/web/src/app/(app)/account/page.tsx`
- Test: `apps/web/test/access.test.tsx`

- [ ] **Step 1:** Tests : un Administrateur ne voit pas l'option Super Administrateur ; l'utilisateur voit ses sessions et peut en révoquer une autre ; retrait d'un accès demande saisie de confirmation.
- [ ] **Step 2–4:** FAIL → implémenter (consomme Task 8) → PASS.
- [ ] **Step 5:** Commit `feat(web): access management and sessions`.

---

# Phase 3 — Automod et sécurité

### Task 22: Automodération

**Files:**
- Create: `packages/core/src/automod/{detectors.ts,engine.ts}`, `packages/core/src/services/automod.ts`, `apps/server/src/discord/events/automod.ts`, `apps/server/src/api/routes/automod.ts`, `apps/web/src/app/(app)/automod/page.tsx`
- Migration: `AutomodRule`, `AutomodHit`
- Test: `packages/core/test/automod/detectors.test.ts`, `packages/core/test/services/automod.test.ts`

**Interfaces:**
- Produces: détecteurs purs `detectSpam`, `detectRepeat`, `detectMentions`, `detectLinks`, `detectInvites`, `detectBlacklist`, `detectFlood`, `detectLength`, `detectCharRepeat`, `detectNewAccount` : `(msg: MessageSample, history: MessageSample[], rule: RuleConfig) => Hit | null` ; `evaluateMessage(ctx, msg): Promise<AutomodOutcome>` (exemptions rôle/membre/salon ; actions : delete, warn, timeout, notify, addToCase ; **mode simulation = journalise sans agir**).

- [ ] **Step 1:** Tests : chaque détecteur positif/négatif ; blacklist contourne les accents/majuscules ; regex utilisateur avec motif catastrophique (`(a+)+$`) rejetée à l'enregistrement et jamais exécutée sans timeout ; membre exempté ignoré ; simulation → aucune action Discord mais `AutomodHit.simulated=true` ; staff jamais sanctionné automatiquement (hiérarchie) ; suppression d'un message déjà supprimé → pas d'erreur.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat: automod`.

### Task 23: Anti-raid et sécurité

**Files:**
- Create: `packages/core/src/services/security.ts`, `packages/core/src/security/window.ts`, `apps/server/src/discord/events/security.ts`, `apps/server/src/api/routes/security.ts`, `apps/web/src/app/(app)/security/page.tsx`
- Migration: `SecurityEvent`, `ProtectionState`
- Test: `packages/core/test/services/security.test.ts`

**Interfaces:**
- Produces: `SlidingWindow` (compteur par fenêtre) ; `onMemberJoin|onMemberLeave|onChannelCreate|onRoleCreate|onPermissionChange|onMentionWave` → `SecurityEvent` + alerte staff ; niveaux `normal | enhanced | lockdown` ; `setProtectionLevel(ctx, actor, level)` ; `lockdown(ctx, actor)` / `liftLockdown` (verrouille les salons non exemptés, mémorise l'état précédent pour restauration exacte).

- [ ] **Step 1:** Tests : N arrivées dans la fenêtre → événement + alerte, **aucun kick/ban sans règle d'action activée** ; avec règle activée → action appliquée, sauf sur membres de rang protégé ; compte trop récent signalé selon seuil ; lockdown puis levée restaure les permissions initiales de chaque salon ; deux déclenchements rapprochés ne créent pas d'alertes en double (anti-spam d'alerte) ; Modérateur → 403 sur `lockdown`.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat: anti-raid and security`.

---

# Phase 4 — Tickets

### Task 24: Tickets

**Files:**
- Create: `packages/core/src/services/tickets.ts`, `apps/server/src/discord/{components/tickets.ts,events/tickets.ts}`, `apps/server/src/api/routes/tickets.ts`, `apps/web/src/app/(app)/tickets/{page.tsx,[id]/page.tsx}`
- Migration: `TicketCategory`, `Ticket`, `TicketParticipant`, `TicketMessage`, `TicketTranscript`, `TicketRating`
- Test: `packages/core/test/services/tickets.test.ts`

**Interfaces:**
- Produces: `publishPanel(ctx, actor, channelId)` ; `openTicket(ctx, userId, categoryId)` (un seul ticket ouvert par membre et par catégorie, limite configurable) ; `assign`, `addParticipant`, `removeParticipant`, `close`, `reopen`, `buildTranscript(ctx, ticketId): Promise<string>` (HTML échappé) ; `rate(ctx, ticketId, score 1–5)` ; permissions du salon dérivées de la catégorie.

- [ ] **Step 1:** Tests : second ticket dans la même catégorie → refusé avec lien vers l'existant ; transcription échappe le HTML (`<script>` neutralisé) ; fermeture génère la transcription avant suppression du salon ; participant retiré perd l'accès ; seul le staff de la catégorie peut `assign` ; Lecteur voit la liste mais pas le contenu sans `ticket.read` ; note hors 1–5 → `ValidationError`.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat: ticket system`.

---

# Phase 5 — Messages et outils communautaires

### Task 25: Embeds, messages du bot, annonces programmées, bienvenue/départ

**Files:**
- Create: `packages/core/src/services/messages.ts`, `apps/server/src/api/routes/messages.ts`, `apps/server/src/discord/events/welcome.ts`
- Migration: `EmbedTemplate`, `ScheduledMessage`
- Test: `packages/core/test/services/messages.test.ts`

**Interfaces:**
- Produces: `validateEmbed(input): Embed` (limites Discord : titre 256, description 4096, 25 champs, total 6000, URLs `https` uniquement) ; `sendEmbed`, `editBotMessage` (refuse un message qui n'est pas du bot) ; `scheduleMessage/updateScheduledMessage/disable/delete` ; rendu des variables `{user}`, `{server}`, `{memberCount}` échappées (jamais de `@everyone` injecté sauf permission explicite) ; messages bienvenue/départ/attribution de rôle.

- [ ] **Step 1:** Tests : embed dépassant 6000 caractères → `ValidationError` ; URL `javascript:` refusée ; variable utilisateur contenant `@everyone` → neutralisée (`allowedMentions`) ; annonce désactivée ne part pas ; annonce échue pendant l'arrêt part au démarrage (une seule fois) ; édition d'un message non-bot → refus.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat: embeds, scheduled and welcome messages`.

### Task 26: Panneaux de rôles et sondages

**Files:**
- Create: `packages/core/src/services/{rolePanels,polls}.ts`, `apps/server/src/discord/components/{rolePanels,polls}.ts`
- Migration: `RolePanel`, `Poll`, `PollVote`
- Test: `packages/core/test/services/rolePanels.test.ts`, `packages/core/test/services/polls.test.ts`

**Interfaces:**
- Produces: `createRolePanel(ctx, actor, { channelId; mode: 'buttons'|'menu'; roles: {roleId; label}[] })` (refuse un rôle dangereux ou au-dessus du bot) ; `toggleRole(ctx, userId, panelId, roleId)` ; `createPoll`, `vote(ctx, pollId, userId, option)` (un vote par membre, modifiable), `closePoll`.

- [ ] **Step 1:** Tests : panneau avec rôle `Administrator` → refus ; rôle supprimé depuis → clic renvoie message clair ; double vote remplace l'ancien ; sondage clos refuse les votes ; sondage à échéance se clôt (job).
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat: role panels and polls`.

### Task 27: Pages web messages (créateur d'embeds visuel)

**Files:**
- Create: `apps/web/src/app/(app)/messages/{page.tsx,new/page.tsx}`, `apps/web/src/components/EmbedBuilder.tsx`, `apps/web/src/components/EmbedPreview.tsx`
- Test: `apps/web/test/embedBuilder.test.tsx`

- [ ] **Step 1:** Tests : l'aperçu reflète les champs saisis ; dépasser une limite affiche l'erreur et désactive « Publier » ; l'aperçu n'interprète jamais de HTML saisi.
- [ ] **Step 2–4:** FAIL → implémenter (annonces programmées modifiables/désactivables/supprimables, panneaux de rôles, sondages) → PASS ; `pnpm --filter web build`.
- [ ] **Step 5:** Vérification manuelle navigateur ; commit `feat(web): embed builder and messages pages`.

---

# Phase 6 — Finition

### Task 28: Rétention et suppression de données personnelles

**Files:**
- Create: `packages/core/src/services/retention.ts`, `apps/server/src/api/routes/privacy.ts`
- Test: `packages/core/test/services/retention.test.ts`

**Interfaces:**
- Produces: `purgeExpired(ctx): Promise<{ messages: number; logs: number }>` (job quotidien) ; `eraseMemberData(ctx, actor, userId): Promise<void>` (anonymise `MemberProfile`, `MessageLog`, notes ; conserve les sanctions avec identifiant haché ; audit non nominatif) ; permission `access.manage` requise.

- [ ] **Step 1:** Tests : messages de 31 j supprimés, de 29 j conservés ; journaux > 180 j supprimés ; `eraseMemberData` retire noms/avatars et contenus mais garde le numéro de cas ; refus pour un Modérateur.
- [ ] **Step 2–4:** FAIL → implémenter → PASS.
- [ ] **Step 5:** Commit `feat: data retention and erasure`.

### Task 29: Docker, déploiement et documentation

**Files:**
- Create: `docker/Dockerfile.server`, `docker/Dockerfile.web`, `docker/caddy/Caddyfile`, `docker-compose.yml`, `scripts/backup.ps1`, `scripts/backup.sh`, `scripts/restore.sh`, `README.md`, `docs/{discord-developer-portal.md,oauth2.md,install-bot.md,development.md,production.md,backup-restore.md,permissions-intents.md,api.md,modules.md}`

- [ ] **Step 1:** Test de fumée : `docker compose config` valide ; `docker compose build` réussit ; `docker compose up -d` → `GET /api/v1/health` répond 200 et la migration s'applique (`prisma migrate deploy` à l'entrée du conteneur serveur).
- [ ] **Step 2:** Écrire les guides (création de l'application, intents privilégiés à cocher, scopes OAuth2 `identify guilds`, URL de redirection, URL d'invitation du bot avec les permissions justifiées une à une, développement, production sur VPS avec Caddy, sauvegarde `pg_dump` et restauration testée) ; API documentée via OpenAPI servi sur `/api/v1/docs` (désactivé en production sauf Super Admin).
- [ ] **Step 3:** Tester la restauration sur une base vide et noter le résultat dans `docs/backup-restore.md`.
- [ ] **Step 4:** Commit `chore: docker, deployment, documentation`.

### Task 30: Vérification finale et passe de sécurité

- [ ] **Step 1:** `pnpm check` sur tout le monorepo ; `pnpm --filter web build` ; `pnpm commands:deploy --dry-run` valide le payload.
- [ ] **Step 2:** Exécuter la matrice de permissions complète et les tests d'intégration ; confirmer qu'aucun secret n'est dans le dépôt (`git grep` sur motifs de tokens) et que le bundle web ne contient ni `DISCORD_TOKEN` ni `CLIENT_SECRET`.
- [ ] **Step 3:** Parcours de bout en bout avec le vrai serveur Arasaka (nécessite le token et les identifiants OAuth fournis par l'utilisateur) : connexion, une sanction depuis le web, la même depuis Discord, refus d'une action hiérarchiquement interdite, un ticket, un embed programmé.
- [ ] **Step 4:** Revue de sécurité (`security-review`) puis correction des constats ; commit `chore: final verification`.
