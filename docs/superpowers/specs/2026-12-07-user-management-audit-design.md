# Extension : gestion avancée des membres, suivi d'activité et audit — conception

## Intention
Ouvrir la fiche de n'importe quel membre et y retrouver qui il est, ce que le bot a observé (messages en métadonnées, vocal, rôles, pseudos), ses sanctions, les notes du staff et toute action administrative le concernant. Retracer précisément les actions du staff : qui, sur qui, quand, depuis quelle interface, avec quel résultat. Tout est réel (aucune donnée fictive), vérifié côté backend, intégré à l'existant.

## Objectifs / non-objectifs / anti-objectifs
- Objectifs : fiche à 10 onglets, timeline filtrable, recherche multicritère, journal d'audit append-only avec corrélation, statistiques du staff et par membre, automatisations en simulation, commandes `/user`, `/audit`, `/staff`, rétention et traçabilité des consultations sensibles.
- Non-objectifs : audio vocal, DM, rétro-collecte de messages non vus, activité hors serveur, contenu de l'activité Discord (jeux, Spotify).
- Anti-objectifs : noter la « qualité » d'un modérateur ; sanction automatique sur une simple interprétation ; ralentir la réception des événements Discord ; exposer les infos internes à des membres ordinaires.

## Approches considérées
1. **Événements bruts seuls** (une ligne par événement, index) : simple, mais les graphiques sur des mois deviennent lents et la table gonfle.
2. **Événements bruts + agrégats horaires + purge par rétention, PostgreSQL seul** (retenue) : stats instantanées, volume borné, aucune infrastructure nouvelle.
3. **Base analytique dédiée (TimescaleDB/ClickHouse)** : meilleure à très grande échelle, mais lourde à exploiter pour un seul serveur ; écartée.

Choix fait par le déléguant (« estime ce qui est le mieux ») : option 2.

## Décisions de conception (mes choix)
**Données** (réutiliser l'existant, ajouter le reste)
- Existant réutilisé : `MemberProfile`, `StaffNote` (notes), `ModCase`/`Sanction`/`SanctionEvent` (dossiers et décisions), `AuditLog` (étendu), tickets.
- Étendus : `MemberProfile` + `category`, `trustLevel` (0–5), `watchStatus` (none/watch/restricted), compteurs dénormalisés (`messageCount`, `lastActivityAt`). `AuditLog` + `correlationId`, `commandId`, `reason`, `oldValue`/`newValue` (en plus de before/after).
- Nouveaux : `MemberTag` (tags internes), `RoleChange` (historique des rôles : ajout/retrait, auteur si connu, origine), `NicknameChange`, `MessageEvent` (create/edit/delete : id, salon, longueur, pièces jointes, **sans contenu**), `MessageHourly` (agrégat guilde/membre/salon/heure), `VoiceSession` (+ `VoiceEvent` : join/leave/move/mute/deaf), `ActivityEvent` (événements serveur : arrivée, départ, réintégration, interactions bot), `AutomationRule`/`AutomationEvent`.
- Chaque événement porte `origin = 'discord'` (reçu directement) ou `'inferred'` (déduit, ex. durée de session approximative).
- Index : (guildId, userId, at), (guildId, actorId, at), (guildId, type, at), (guildId, source, at), unicité sur la clé d'événement Discord pour dédoublonner.

**Ingestion** : file mémoire bornée dans le processus, insertion par lots (≈1 s ou 200 événements), `createMany skipDuplicates`, flush à l'arrêt (SIGTERM), reprise avec délai en cas d'erreur, compteur d'événements perdus journalisé. Les gestionnaires Discord ne font que `enqueue()` (jamais d'attente base).

**Append-only** : déclencheur PostgreSQL refusant UPDATE/DELETE sur `AuditLog` et les tables d'événements, sauf transaction de maintenance (`SET LOCAL arasaka.maintenance='on'`, réservée à la purge de rétention et à l'effacement RGPD). Les corrections sont de nouveaux événements.

**Lecture** : timeline unifiée par requête agrégée (audit, sanctions, activité, vocal, notes, rôles) avec pagination par curseur (horodatage, id) ; recherche membres en SQL sur compteurs dénormalisés ; export CSV/JSON selon permission.

**Permissions** (vérifiées dans les services) : nouvelles clés `member.tags`, `activity.read`, `activity.export`, `audit.read`, `audit.export`, `audit.settings`, `staff.stats`. Notes internes : `member.note` ; contenu des messages : `log.read`. Valeurs par défaut par rôle interne ; toute lecture sensible (notes, contenu, audit d'un membre) crée une entrée « consultation » dans l'audit.

**Automatisations** : module de configuration `automations` ; chaque règle : activable, simulable, journalisée (`AutomationEvent`), coupable seule. Règles : alerte staff au Nᵉ sanction, dossier automatique à la première sanction, notification d'arrivée, détection de spam (alerte, jamais de sanction), attribution/retrait de rôle (existant).

**Rétention** : événements bruts 90 j (réglable), agrégats 2 ans, audit 2 ans (réglable) avec export avant purge ; sauvegardes : scripts existants.

**Intents** : Message Content reste nécessaire seulement pour le contenu (optionnel) et l'automod ; Presence est **activé par défaut** (décision de l'utilisateur) : statut affiché sur la fiche, texte d'activité jamais stocké ; `ENABLE_PRESENCE_INTENT=false` pour le couper. L'intent doit être coché dans le Developer Portal.

**Tableau de bord** : membres (tableau avancé), fiche à 10 onglets, page Audit avec panneau latéral, page Analytics du staff, graphiques Recharts.

## Phases
1. Socle : migration, déclencheur append-only, `AuditLog` étendu + corrélation + origine (toutes les actions existantes), ingestion asynchrone.
2. Suivi : messages (métadonnées), vocal, rôles, pseudos, arrivées/départs, agrégats.
3. Fiche membre, timeline, tags/catégorie/confiance/surveillance, recherche, actions groupées étendues.
4. Statistiques du staff et par membre, automatisations, commandes.
5. Pages du tableau de bord, documentation des données, vérification (volumétrie : 1 M de lignes générées en test).

## Laissé au constructeur
Libellés exacts, disposition visuelle, seuils par défaut des automatisations, choix des couleurs/icônes de la timeline.
