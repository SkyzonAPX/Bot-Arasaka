# Gestion avancée des membres, activité et audit — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fiche membre à 10 onglets, suivi d'activité (messages en métadonnées, vocal, rôles, pseudos), timeline, recherche, journal d'audit append-only corrélé, statistiques du staff, automatisations en simulation, commandes `/user` `/audit` `/staff`.

**Architecture:** Extension du monorepo existant (core = services + Prisma ; server = routes/commandes/événements Discord minces ; web = pages). Les événements Discord passent par une file asynchrone (`ActivityIngestor`) qui insère par lots ; les lectures utilisent des agrégats horaires et des compteurs dénormalisés ; l'audit est protégé par un déclencheur PostgreSQL.

**Tech Stack:** TypeScript strict, Prisma/PostgreSQL, discord.js v14, Fastify, Next.js, Recharts, Vitest (tests sur vrai Postgres, `FakeGateway`).

**Spec:** `docs/superpowers/specs/2026-12-07-user-management-audit-design.md`

## Global Constraints

- Existant à réutiliser, pas à refaire : `StaffNote`, `ModCase`, `Sanction`, `SanctionEvent`, `AuditLog`, `bulk.ts`, `logging.ts`, `retention.ts`, `config.ts` (modules), `FakeGateway`, `createTestDb()`.
- Toute action passe par un service du `core` recevant `Actor` + `ServiceContext` ; routes et commandes sont de fins adaptateurs ; permission vérifiée dans le service (`requirePermission`).
- Migrations : `prisma migrate diff` puis `migrate deploy` + `generate` (depuis `packages/core`, `DATABASE_URL=postgresql://arasaka:arasaka_dev@localhost:55432/arasaka?schema=public`). Les tests utilisent Postgres sur `localhost:55432` (Docker `docker-compose.dev.yml`).
- Les gestionnaires d'événements Discord n'attendent jamais la base : `enqueue()` seulement.
- Aucun contenu de message stocké par le suivi d'activité (contenu : module `logging` existant, inchangé). Aucun DM, aucun audio, aucun texte d'activité Discord.
- Chaque événement observé porte `origin: 'discord' | 'inferred'`.
- Interface en français ; pas de données fictives ; `pnpm check` vert avant chaque commit ; commits `feat:`/`fix:`/`chore:` avec la ligne Co-Authored-By de la session.
- Presence activé par défaut (`ENABLE_PRESENCE_INTENT=true`) ; le statut seul est affiché, jamais le texte d'activité.
- Codes d'action d'audit : l'`action` stockée reste pointée (`member.nickname`, …) ; un catalogue partagé `AUDIT_ACTION_CODES` la traduit en codes affichés/exportés (`NICKNAME_CHANGE`, `TIMEOUT`, `ROLE_ADD`…).

## Review Focus

- Rafale d'événements Discord (10 000 messages en quelques secondes) : la file reste bornée, aucun événement perdu sans compteur, les gestionnaires ne bloquent pas.
- Redémarrage pendant une session vocale ou avec la file non vide : flush à l'arrêt ; sessions orphelines refermées au démarrage avec `origin: 'inferred'`.
- Un membre sans aucune activité enregistrée : fiche, timeline et statistiques affichent « aucune donnée », jamais d'erreur ni de zéros trompeurs ; message explicite « non observé par le bot ».
- Erasure RGPD et purge de rétention sur des tables protégées par le déclencheur append-only.
- Lecture d'une donnée sensible (notes, contenu) par un rôle sans permission : refus côté backend, y compris via export.
- Pagination par curseur stable avec horodatages identiques ; 1 M de lignes sans balayage complet.

---

### Task 31: Socle — schéma, append-only, audit étendu

**Files:**
- Modify: `packages/core/prisma/schema.prisma`, `packages/core/src/actor.ts`, `packages/core/src/services/audit.ts`, `packages/core/src/services/retention.ts`
- Create: `packages/core/prisma/migrations/<ts>_activity_audit/migration.sql` (+ trigger SQL), `packages/core/src/db/maintenance.ts`, `packages/shared/src/audit.ts`
- Test: `packages/core/test/services/auditAppendOnly.test.ts`

**Interfaces:**
- Produces: modèles `MemberTag{guildId,userId,tag,createdBy,createdAt}`, `RoleChange{guildId,userId,roleId,kind:'add'|'remove',actorId?,origin,source,at}`, `NicknameChange{guildId,userId,oldNick?,newNick?,actorId?,origin,at}`, `MessageEvent{id,guildId,userId,channelId,messageId,kind:'create'|'edit'|'delete',length,attachments,at,@@unique[guildId,messageId,kind,at]}`, `MessageHourly{guildId,userId,channelId,hour,count,@@id}`, `VoiceEvent{guildId,userId,channelId,kind:'join'|'leave'|'move'|'mute'|'unmute'|'deaf'|'undeaf',fromChannelId?,at,origin}`, `VoiceSession{id,guildId,userId,channelId,startedAt,endedAt?,durationSec?,origin}`, `ActivityEvent{id,guildId,userId,type,data,origin,at}`, `AutomationEvent{id,guildId,ruleId,userId?,simulated,outcome,detail,at}` ; colonnes `MemberProfile.category?, trustLevel Int @default(0), watchStatus @default("none"), messageCount Int @default(0), lastActivityAt` (existe) ; `AuditLog` + `correlationId?`, `commandId?`, `reason?`, `oldValue Json?`, `newValue Json?`.
- Produces: `Actor` gagne `correlationId?: string; commandId?: string`. `AuditEntry` gagne `reason?`, `oldValue?`, `newValue?`, `correlationId?`. `withMaintenance<T>(prisma, fn: (tx) => Promise<T>): Promise<T>` (transaction avec `SET LOCAL arasaka.maintenance='on'`). `AUDIT_ACTION_CODES: Record<string,string>` et `auditCode(action: string): string` (repli : l'action en majuscules).
- Index sur chaque table : (guildId,userId,at) ; (guildId,type|kind,at) ; `AuditLog` : (guildId,actorId,createdAt), (guildId,targetId,createdAt), (guildId,source,createdAt), (guildId,action,createdAt), (correlationId).

- [ ] **Step 1: Write failing tests** `auditAppendOnly.test.ts` : `audit()` stocke `correlationId/reason/oldValue/newValue` ; `prisma.auditLog.update(...)` et `.delete(...)` rejettent (erreur contenant `append-only`) ; la même opération dans `withMaintenance` réussit ; `eraseMemberData` et `purgeExpired` fonctionnent toujours ; `auditCode('member.nickname') === 'NICKNAME_CHANGE'`.
- [ ] **Step 2:** Lancer : FAIL.
- [ ] **Step 3:** Modifier le schéma, générer la migration (`migrate diff`), y ajouter la fonction PL/pgSQL `arasaka_append_only()` (refuse UPDATE/DELETE sauf `current_setting('arasaka.maintenance', true) = 'on'`) et les déclencheurs sur `AuditLog`, `MessageEvent`, `VoiceEvent`, `VoiceSession` (insertion et fermeture de session par UPDATE restent autorisées sur `VoiceSession.endedAt/durationSec` : déclencheur conditionnel), `RoleChange`, `NicknameChange`, `ActivityEvent`, `AutomationEvent`. `MessageHourly` non protégé (agrégat). Implémenter `withMaintenance` et l'utiliser dans `retention.ts` (purge et effacement) ; étendre `audit()`.
- [ ] **Step 4:** Appliquer la migration (`migrate deploy`, `generate`), tests PASS, `pnpm check`.
- [ ] **Step 5:** Commit `feat: activity schema, append-only audit, extended audit entries`.

### Task 32: Ingestion asynchrone

**Files:**
- Create: `packages/core/src/activity/ingestor.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/activity/ingestor.test.ts`

**Interfaces:**
- Produces: `class ActivityIngestor { constructor(ctx: ServiceContext, opts?: { flushMs?: number; batchSize?: number; maxQueue?: number }); enqueue(item: IngestItem): boolean; flush(): Promise<void>; start(): void; stop(): Promise<void>; readonly stats: { queued: number; written: number; dropped: number; failed: number } }` ; `type IngestItem = { table: 'messageEvent' | 'voiceEvent' | 'roleChange' | 'nicknameChange' | 'activityEvent'; data: object }`.
- `enqueue` renvoie `false` et incrémente `dropped` quand la file est pleine (limite par défaut 50 000).

- [ ] **Step 1: Write failing tests** : 1 000 `enqueue` → un seul lot d'`createMany` par `batchSize` ; doublon (même clé unique) écrit une fois ; `stop()` vide la file ; une erreur d'insertion remet le lot en file (`failed`) et réussit au flush suivant ; file pleine → `dropped` ; `enqueue` ne renvoie jamais une promesse (retour synchrone).
- [ ] **Step 2:** FAIL. **Step 3:** implémenter (`createMany({ skipDuplicates: true })` par table, timer `flushMs` 1 000, `unref`). **Step 4:** PASS. **Step 5:** Commit `feat: asynchronous activity ingestion`.

### Task 33: Enregistrement de l'activité (services + événements Discord)

**Files:**
- Create: `packages/core/src/services/activity.ts`, `apps/server/src/discord/events/activity.ts`
- Modify: `apps/server/src/discord/events/index.ts`, `apps/server/src/main.ts` (créer/démarrer/arrêter l'ingestor sur SIGTERM), `packages/core/src/ports/discordGateway.ts` si besoin (listing des vocaux présents au démarrage : `listVoiceStates(): Promise<{ userId; channelId }[]>`, + `FakeGateway` + adaptateur)
- Test: `packages/core/test/services/activity.test.ts`

**Interfaces:**
- Consumes: `ActivityIngestor` (Task 32).
- Produces: `recordMessage(ing, ctx, m: { messageId; channelId; userId; kind: 'create'|'edit'|'delete'; length: number; attachments: number; isBot: boolean })` (ignore les bots ; met à jour `MessageHourly` par incrément et `MemberProfile.messageCount/lastActivityAt` pour `create` via `flush`-time batch) ; `recordVoiceState(ing, ctx, change: { userId; before?: { channelId?; mute; deaf }; after?: { channelId?; mute; deaf } })` (déduit join/leave/move/mute/unmute/deaf/undeaf ; ouvre/ferme `VoiceSession`, `origin: 'discord'` pour les événements, `'inferred'` pour `durationSec`) ; `closeOrphanVoiceSessions(ctx): Promise<number>` (au démarrage : ferme les sessions ouvertes avec `endedAt = dernière activité connue`, `origin: 'inferred'`) ; `recordRoleDiff(ing, ctx, d: { userId; added: string[]; removed: string[]; actorId?: string })` ; `recordNicknameChange(ing, ctx, d: { userId; oldNick?: string; newNick?: string; actorId?: string })` ; `recordMemberLifecycle(ing, ctx, d: { userId; kind: 'join'|'leave'|'rejoin' })` (`rejoin` si un `MemberProfile.leftAt` existe).
- Les événements Discord (`messageCreate/Update/Delete`, `voiceStateUpdate`, `guildMemberUpdate`, `guildMemberAdd/Remove`) appellent ces fonctions sans `await`.

- [ ] **Step 1: Write failing tests** : message créé → 1 `MessageEvent`, `MessageHourly.count` incrémenté, `messageCount` +1 ; message de bot ignoré ; contenu jamais présent dans les colonnes ; séquence vocale join→move→leave → 3 `VoiceEvent`, 2 `VoiceSession` dont durées en secondes ; mute puis unmute → 2 événements ; `closeOrphanVoiceSessions` ferme avec `origin='inferred'` ; diff de rôles → `RoleChange` ; rejoin détecté ; erreur base pendant `enqueue` ne lève pas.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter ; ne jamais lire `message.content` dans l'adaptateur d'événements (seulement `.length` du contenu et `attachments.size`) ; au `ClientReady`, appeler `closeOrphanVoiceSessions` puis rouvrir les sessions des membres actuellement en vocal. **Step 4:** PASS, `pnpm check`. **Step 5:** Commit `feat: member activity recording`.

### Task 34: Données internes du membre et traçabilité des consultations

**Files:**
- Create: `packages/core/src/services/memberProfile.ts`
- Modify: `packages/core/src/permissions/keys.ts`, `packages/core/src/permissions/roles.ts`, `packages/core/src/services/members.ts` (profil enrichi), `packages/core/src/events/types.ts` (`EVENT_PERMISSIONS` si nouvel événement)
- Test: `packages/core/test/services/memberProfile.test.ts`, mettre à jour la matrice de permissions (`packages/core/test/permissions*.test.ts`)

**Interfaces:**
- Produces: clés `member.tags`, `member.profile` (catégorie/confiance/surveillance), `activity.read`, `activity.export`, `audit.read`, `audit.export`, `audit.settings`, `staff.stats`. Défauts : READER → `activity.read`? non (activité = MODERATOR+) ; MODERATOR → `member.tags`, `activity.read`, `audit.read` (propres actions) ; MOD_LEAD → + `member.profile`, `staff.stats`, `activity.export`, `audit.export` ; ADMIN/SUPER_ADMIN → tout dont `audit.settings`.
- `addTag/removeTag(ctx, actor, { userId; tag }): Promise<string[]>` (tag 1–32 car. `[a-z0-9_-]`, max 20 par membre, `oldValue/newValue` dans l'audit) ; `setMemberCategory(ctx, actor, { userId; category: string | null })` ; `setTrustLevel(ctx, actor, { userId; level: 0..5; reason })` ; `setWatchStatus(ctx, actor, { userId; status: 'none'|'watch'|'restricted'; reason })` ; `recordSensitiveRead(ctx, actor, { kind: 'notes'|'messages'|'audit'|'profile'; targetId?: string }): Promise<void>` (écrit `sensitive.read` dans l'audit, dédupliqué par acteur+cible+type sur 5 minutes).
- `replaceRoles(ctx, actor, { userId; roleIds: string[]; reason: string }): Promise<{ added: string[]; removed: string[] }>` (calcule le diff, applique `assertBelowBot` + hiérarchie de l'acteur pour chaque rôle touché, un audit par rôle avec le même `correlationId`) ; `assignCase(ctx, actor, { caseId: string; moderatorId: string }): Promise<void>` (permission `sanction.revert`, modérateur doit avoir un accès interne, audit ancienne/nouvelle valeur) ; `getEffectivePermissions(ctx, actor, userId): Promise<{ role: string | null; grants: PermissionKey[]; highestDiscordRole: { id; name; position } | null }>` (permission `member.view`, alimente l'onglet « Rôles et permissions »).
- `getMemberProfile` renvoie en plus : `tags`, `category`, `trustLevel`, `watchStatus`, `messageCount`, `lastActivityAt`, `presence`, `nicknameHistory`, `moderationStatus` (`{ activeWarns, timeoutUntil, banned }`), `staffInterventions` (nombre d'entrées d'audit ciblant le membre) ; champs internes `null` sans la permission.

- [ ] **Step 1: Write failing tests** : `replaceRoles` refuse un rôle au-dessus de l'acteur sans toucher aux autres, `assignCase` refuse un modérateur sans accès ; un MODERATOR ne voit pas `category/trustLevel/watchStatus` (null) ni notes sans `member.note` ; ajout/retrait de tag audité avec ancienne/nouvelle valeur ; tag invalide et 21ᵉ tag refusés ; `setTrustLevel(6)` → `ValidationError` ; lecture des notes crée une entrée `sensitive.read` (une seule dans 5 min) ; hiérarchie respectée (`assertCanActOn`) pour les modifications ; matrice de permissions mise à jour.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter + clés + défauts. **Step 4:** PASS. **Step 5:** Commit `feat: member internal data and sensitive-read audit`.

### Task 35: Timeline et statistiques individuelles

**Files:**
- Create: `packages/core/src/services/timeline.ts`, `packages/core/src/services/memberAnalytics.ts`, `packages/shared/src/timeline.ts`
- Test: `packages/core/test/services/timeline.test.ts`, `packages/core/test/services/memberAnalytics.test.ts`

**Interfaces:**
- Produces: `TIMELINE_CATEGORIES = ['member','message','voice','role','nickname','sanction','note','staff','ticket','automation'] as const` (shared, avec libellé/icône/couleur) ; `getTimeline(ctx, actor, userId, q: { categories?: TimelineCategory[]; from?: Date; to?: Date; search?: string; cursor?: string; limit?: number /*≤100, déf. 50*/ }): Promise<{ items: TimelineItem[]; nextCursor: string | null }>` avec `TimelineItem = { id: string; at: Date; category: TimelineCategory; type: string; title: string; actorId: string | null; origin: 'discord'|'inferred'|'staff'|'system'; caseNumber?: number; data: Record<string, unknown> }`. Permission `activity.read` ; catégories `note` exigent `member.note`, `message` (contenu) jamais renvoyé.
- `getMemberAnalytics(ctx, actor, userId, q: { from: Date; to: Date; compareTo?: { from: Date; to: Date } }): Promise<{ messages: { total; byDay: {day;count}[]; byHour: number[24]; byWeekday: number[7]; topChannels: {channelId;count}[] }; voice: { sessions; totalSec; byDay }; joins: { at; kind }[]; roleEvolution: RoleChange[]; sanctionEvolution: {day; count}[]; comparison?: {...} ; observed: { messagesSince: Date | null } }` (`observed.messagesSince` = date du plus ancien événement du membre ; sert au message « non observé avant »).
- Curseur : base64 de `(at ISO, id)`, ordre `at desc, id desc`.

- [ ] **Step 1: Write failing tests** : timeline fusionne événements de 5 sources triés ; filtre catégories/période/recherche ; deux événements au même instant paginés sans doublon ni trou (curseur) ; `note` masqué sans `member.note` ; refus sans `activity.read` ; analytics : agrégats corrects depuis `MessageHourly` (pas de balayage de `MessageEvent`), comparaison de deux périodes, membre sans activité → totaux 0 et `observed.messagesSince === null` ; 50 000 lignes générées dans le test → page en moins de 500 ms.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter (requêtes par source avec `LIMIT limit+1` puis fusion en mémoire ; agrégats SQL via `$queryRaw` sur `MessageHourly`/`VoiceSession`). **Step 4:** PASS. **Step 5:** Commit `feat: member timeline and analytics`.

### Task 36: Recherche avancée de membres et actions groupées étendues

**Files:**
- Create: `packages/core/src/services/memberSearch.ts`, `packages/shared/src/memberSearch.ts`
- Modify: `packages/core/src/services/bulk.ts`, `packages/core/src/services/members.ts` (`listMembers` délègue aux filtres)
- Test: `packages/core/test/services/memberSearch.test.ts`, étendre `bulk.test.ts`

**Interfaces:**
- Produces: `searchMembers(ctx, actor, f: MemberSearchFilter, paging: { cursor?: string; limit?: number }): Promise<{ items: MemberRow[]; nextCursor: string | null; total: number | null }>` avec `MemberSearchFilter = { query?; roleId?; joinedAfter?; joinedBefore?; minTenureDays?; minSanctions?; minWarns?; hasActiveTimeout?; tag?; category?; hasNote?; inactiveForDays?; minMessages?; hasVoice?; status?: 'present'|'left'; sort? }` (tous combinables en AND) ; `MemberRow` gagne `sanctionCount`, `tags`, `lastActivityAt`, `messageCount` ; `exportMembers(ctx, actor, f): Promise<{ contentType; filename; body }>` (permission `activity.export`, colonnes limitées aux champs visibles de l'acteur, `csvCell` pour l'échappement) ; `resolveBulkTargets(ctx, actor, f): Promise<string[]>` (≤ 25, sinon `ValidationError`).
- `BulkAction` gagne `'tag.add' | 'tag.remove' | 'note.add'` (permissions `member.tags`, `member.note`) ; `prepareBulk` renvoie en plus `consequences: string` (phrase décrivant l'effet).

- [ ] **Step 1: Write failing tests** : chaque filtre isolé puis combinés (« rejoint depuis 7 j » ; « >3 warnings » ; « sans activité depuis 30 j » ; « avec note interne ») ; `inactiveForDays` inclut les membres sans activité enregistrée ; export refusé sans `activity.export` et sans colonne `note` pour qui n'a pas `member.note` ; bulk `tag.add` applique la hiérarchie par cible ; `consequences` non vide ; `total` calculé seulement si demandé.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter en SQL (Prisma `where` + `$queryRaw` pour les comptes de sanctions/notes via sous-requêtes ; compteurs dénormalisés pour messages/activité). **Step 4:** PASS. **Step 5:** Commit `feat: advanced member search and extended bulk actions`.

### Task 37: Journal d'audit et statistiques du staff

**Files:**
- Create: `packages/core/src/services/auditLogs.ts`, `packages/core/src/services/staffStats.ts`
- Modify: `apps/server/src/discord/commands/registry.ts` (renseigner `commandId`/`correlationId` dans l'`Actor`), `apps/server/src/api/auth/guard.ts` (`actorFor` : `correlationId = req.id`)
- Test: `packages/core/test/services/auditLogs.test.ts`, `packages/core/test/services/staffStats.test.ts`

**Interfaces:**
- Produces: `searchAudit(ctx, actor, f: { q?; actorId?; targetId?; action?: string; origin?: AuditOrigin; outcome?; from?; to?; correlationId?; cursor?; limit? }): Promise<{ items: AuditRow[]; nextCursor: string | null }>` où `AuditRow = { id; at; actorId; targetId; action; code; source; outcome; reason; oldValue; newValue; correlationId; commandId; meta; ip? }` (`ip`/`userAgent` seulement avec `audit.settings`) ; permission `audit.read` : un acteur sans `audit.export` ni rôle ≥ MOD_LEAD ne voit que ses propres actions ; `getAuditEntry(ctx, actor, id)` ; `exportAudit(ctx, actor, f, format: 'csv'|'json')` (`audit.export`, journalisé, `csvCell`) ; `AuditOrigin = 'dashboard'|'discord'|'automod'|'system'|'external'`.
- `staffActivity(ctx, actor, q: { actorIds?: string[]; from: Date; to: Date; bucket?: 'day'|'week' }): Promise<StaffRow[]>` avec `StaffRow = { actorId; warns; timeouts; kicks; bans; unbans; roleChanges; notes; adminActions; total; byBucket: {bucket;count}[] }` ; `compareStaff(ctx, actor, actorIds: string[], range)` ; périodes prédéfinies via `periodRange(kind: 'today'|'week'|'month', now: Date)`. Permission `staff.stats` ; la réponse inclut `disclaimer: string` (« Compte des actions enregistrées, pas une mesure de qualité »).

- [ ] **Step 1: Write failing tests** : filtres (acteur, cible, type, origine, résultat, période, ID Discord) ; un MODERATOR ne voit que ses actions ; `ip` masqué sans `audit.settings` ; export audité ; deux actions d'une même commande partagent `correlationId` (commande `/moderation ban` → audit ban + sanction) ; `staffActivity` compte correctement par type et période, ignore `permission.denied` et `sensitive.read` ; `compareStaff` renvoie une ligne par modérateur ; `disclaimer` présent ; pagination curseur.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter (comptes via `groupBy` sur `AuditLog` indexé). **Step 4:** PASS. **Step 5:** Commit `feat: audit search and staff statistics`.

### Task 38: Automatisations

**Files:**
- Create: `packages/core/src/services/automations.ts`, `packages/shared/src/automations.ts`
- Modify: `packages/shared/src/config.ts` (module `automations`), `packages/core/src/services/config.ts` (`WRITE_PERMISSION.automations = 'audit.settings'`, `references()`), `packages/core/src/services/moderation.ts`/`sanctions.ts` (appel après création d'une sanction), `apps/server/src/discord/events/members.ts`
- Test: `packages/core/test/services/automations.test.ts`

**Interfaces:**
- Produces: module `automations = { enabled; rules: Record<AutomationRuleId, { enabled: boolean; simulate: boolean; params }> }` avec `AutomationRuleId = 'sanctionThresholdAlert' | 'firstSanctionCase' | 'joinNotification' | 'spamAlert' | 'repeatBehaviorAlert'` (défauts : tout `enabled:false`, `simulate:true`) ; `runAutomation(ctx, ruleId, event): Promise<AutomationOutcome>` ; hooks `onSanctionCreated(ctx, s)`, `onMemberJoined(ctx, m)`, `onMessageBurst(ctx, userId, count)`. Chaque exécution écrit un `AutomationEvent` (`simulated`, `outcome: 'executed'|'simulated'|'skipped'|'failed'`, `detail`) et un audit `automation.run`. Les règles n'agissent que par alerte (message dans un salon, `SecurityEvent`) ou annotation (création de dossier) : **aucune sanction**.

- [ ] **Step 1: Write failing tests** : règle désactivée → rien ; `simulate:true` → `AutomationEvent.simulated=true`, aucun effet ; seuil de 3 sanctions → alerte une seule fois par membre et par période ; première sanction → `ModCase` créé et rattaché ; une règle en échec n'empêche ni la sanction ni les autres règles ; `updateConfig` exige `audit.settings`.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** PASS. **Step 5:** Commit `feat: configurable user automations`.

### Task 39: Rétention, archivage et effacement étendus

**Files:**
- Modify: `packages/core/src/services/retention.ts`, `packages/shared/src/config.ts` (`logging` : `activityRetentionDays` déf. 90, `aggregateRetentionDays` déf. 730, `auditRetentionDays` déf. 730), `apps/web/src/app/(app)/config/page.tsx`
- Test: `packages/core/test/services/retention.test.ts` (étendre)

**Interfaces:**
- Produces: `purgeExpired` purge `MessageEvent/VoiceEvent/VoiceSession/ActivityEvent/RoleChange/NicknameChange` au-delà de `activityRetentionDays`, `MessageHourly` au-delà de `aggregateRetentionDays`, `AuditLog` et `AutomationEvent` au-delà de `auditRetentionDays`, toutes dans `withMaintenance` ; `exportExpiredAudit(ctx, actor): Promise<{ filename; body }>` (JSONL des entrées qui seraient purgées, `audit.export`) ; `eraseMemberData` couvre les nouvelles tables (events → `userId` haché, `MemberTag` supprimés, `MessageEvent.messageId` conservé) et laisse `MessageHourly` agrégé par salon sans identifiant (ligne supprimée).

- [ ] **Step 1: Write failing tests** : événements de 91 jours supprimés, de 89 conservés ; agrégats plus longs ; audit de 731 jours supprimé ; export JSONL contient exactement les entrées expirées ; effacement : aucune ligne des nouvelles tables ne contient l'identifiant d'origine.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** PASS. **Step 5:** Commit `feat: retention and erasure for activity data`.

### Task 40: API REST

**Files:**
- Create: `apps/server/src/api/routes/{memberProfile,timeline,audit,staff,automations}.ts`, `packages/shared/src/userManagement.ts` (schémas Zod)
- Modify: `apps/server/src/api/app.ts`, `apps/server/src/api/routes/members.ts` (recherche avancée), `packages/core/src/events/types.ts`
- Test: `apps/server/test/api/userManagement.test.ts`

**Interfaces:**
- Produces (toutes sous `/api/v1`, session + CSRF) : `GET members` (filtres de `MemberSearchFilter`, curseur) ; `GET members/export` ; `PUT members/:id/{tags,category,trust,watch}` ; `GET members/:id/{timeline,analytics,activity,voice,roles-history,nicknames}` ; `GET audit`, `GET audit/:id`, `GET audit/export`, `GET audit/export-expired` ; `GET staff/activity`, `GET staff/compare` ; `GET/PUT automations` (via `config/automations`) , `GET automations/events`.

- [ ] **Step 1: Write failing tests** : pour chaque route : 401 sans session, 403 sans permission, 200 avec ; CSRF requis sur PUT ; une action depuis le dashboard produit une entrée d'audit avec `source='dashboard'` et un `correlationId` ; export avec en-têtes sûrs (`nosniff`, `attachment`).
- [ ] **Step 2:** FAIL. **Step 3:** implémenter (adaptateurs minces). **Step 4:** PASS. **Step 5:** Commit `feat: user management and audit API`.

### Task 41: Commandes Discord

**Files:**
- Create: `apps/server/src/discord/commands/audit.ts`, `apps/server/src/discord/components/pager.ts`
- Modify: `apps/server/src/discord/commands/user.ts`, `apps/server/src/discord/commands/staff.ts`, `apps/server/src/discord/commands/index.ts`
- Test: `apps/server/test/discord/userCommands.test.ts`

**Interfaces:**
- Produces: `/user` sous-commandes `info profile activity timeline history logs analytics roles notes note-add note-remove tags tag-add tag-remove warnings sanctions messages-stats voice-history` ; `/audit` : `user staff search recent export` ; `/staff` : `activity statistics history compare`. Permissions par sous-commande (mêmes clés que le service). `paginate(ctx, pages: EmbedBuilder[] | ((page: number) => Promise<{ embed; hasNext }>))` : boutons Précédent/Suivant limités à l'auteur, expiration 2 min. Réponses éphémères pour les données internes. Les commandes appellent uniquement les services des tâches 34–37 (aucun accès Prisma direct).

- [ ] **Step 1: Write failing tests** : refus sans permission (message clair, rien en base) ; `/user note-add` crée la note et une entrée d'audit `source='discord'` avec `commandId` ; `/audit search` renvoie la page 1 puis la 2 via bouton ; `/user timeline` n'affiche pas les notes sans `member.note` ; `/audit export` fournit un fichier joint pour `audit.export` seulement ; `deploy --dry-run` valide les nouvelles commandes (limites Discord : ≤ 25 sous-commandes par commande, ≤ 100 commandes).
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** PASS + `pnpm commands:deploy --dry-run`. **Step 5:** Commit `feat: user, audit and staff slash commands`.

### Task 42: Tableau de bord — membres et fiche à 10 onglets

**Files:**
- Create: `apps/web/src/app/(app)/members/[id]/tabs/{Overview,Info,Activity,History,Sanctions,Roles,Notes,Messages,Voice,AuditTab}.tsx`, `apps/web/src/components/{Timeline,TimelineFilters,TagEditor,MemberSearchBar,StatCard,ActivityCharts}.tsx`
- Modify: `apps/web/src/app/(app)/members/page.tsx`, `apps/web/src/app/(app)/members/[id]/page.tsx`, `apps/web/src/lib/types.ts`
- Test: `apps/web/test/timeline.test.tsx`, `apps/web/test/memberSearchBar.test.tsx`

**Interfaces:**
- Consumes: routes de la Task 40. Onglets masqués ou grisés selon `can(permission)` ; états vides explicites (« Aucune donnée enregistrée — le bot n'observe que depuis le <date> »).
- Produces: tableau membres (avatar, utilisateur, ID, rôles, ancienneté, sanctions, dernière activité, tags, lien fiche) avec défilement par curseur ; timeline en deux présentations (liste / chronologique), filtres par catégorie, période, recherche, détails dépliables, lien vers le dossier ; graphiques Recharts (activité jour/semaine/mois, heures/jours forts, salons, vocal) avec comparaison de périodes et export.

- [ ] **Step 1: Write failing tests** : la timeline groupe par jour et applique les filtres de catégories ; un événement `sanction` expose le lien vers `/moderation?case=<n>` ; la barre de recherche émet les bons paramètres d'URL ; état vide affiché sans données ; onglet Notes absent sans `member.note`.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** PASS, `pnpm --filter web build`. **Step 5:** Commit `feat(web): advanced members table and member file`.

### Task 43: Tableau de bord — Audit et statistiques du staff

**Files:**
- Create: `apps/web/src/app/(app)/audit/page.tsx`, `apps/web/src/app/(app)/staff/page.tsx`, `apps/web/src/components/{AuditTable,AuditDetailPanel,StaffCharts}.tsx`
- Modify: `apps/web/src/lib/nav.ts` (entrées « Audit » `audit.read`, « Équipe » `staff.stats`), `apps/web/src/app/(app)/config/page.tsx` (rétention, automatisations)
- Test: `apps/web/test/audit.test.tsx`

**Interfaces:**
- Produces: page Audit (date, auteur, cible, action en code, source, résultat, motif, bouton Détails ; panneau latéral avec toutes les colonnes dont ancienne/nouvelle valeur et `correlationId` cliquable pour filtrer ; filtres recherche/membre/admin/type/ID/période/origine/résultat ; export CSV/JSON selon permission) ; page Équipe (périodes Aujourd'hui/Semaine/Mois/personnalisée, tableau par modérateur, comparaison multi-sélection, graphiques, mention du disclaimer) ; formulaire des automatisations avec bascules activer/simuler.

- [ ] **Step 1: Write failing tests** : ouverture du panneau latéral affiche ancienne et nouvelle valeur ; clic sur la corrélation filtre ; boutons d'export absents sans permission ; le disclaimer de la page Équipe est visible.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** PASS, build web. **Step 5:** Commit `feat(web): audit and staff analytics pages`.

### Task 44: Documentation, volumétrie et vérification finale

**Files:**
- Create: `docs/user-data.md` (données enregistrées, durée, accès, base légale/justification, ce qui n'est jamais collecté), `packages/core/test/perf/volume.test.ts`
- Modify: `docs/modules.md`, `docs/permissions-intents.md`, `docs/api.md`, `docs/backup-restore.md` (archivage/export avant purge), `README.md`

- [ ] **Step 1: Write the volume test** : insérer 1 000 000 `MessageEvent`/200 000 `AuditLog` (insertion SQL `generate_series`), puis vérifier que `getTimeline` (page), `searchAudit` (filtre acteur+période), `searchMembers` (filtre combiné) répondent chacun en < 800 ms et utilisent un index (`EXPLAIN` sans `Seq Scan` sur ces tables).
- [ ] **Step 2:** Lancer ; corriger les index manquants (nouvelle migration si besoin).
- [ ] **Step 3:** Documenter chaque fonctionnalité et l'inventaire exact des données collectées.
- [ ] **Step 4:** Vérification finale : `pnpm check`, `pnpm --filter web build`, `pnpm commands:deploy --dry-run`, migrations rejouées sur base vide (`prisma migrate deploy`), cohérence endpoint/permission (un test parcourt les routes enregistrées et vérifie qu'aucune n'est accessible sans session), revue de toute la branche par un relecteur indépendant puis corrections.
- [ ] **Step 5:** Commit `chore: documentation and verification for user management`.
