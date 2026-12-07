# Arasaka — administration Discord

Bot Discord (commandes slash) et tableau de bord web pour **un seul serveur**, partageant le même backend, les mêmes permissions et les mêmes données.

- **Modules** : membres, modération (sanctions, dossiers, actions groupées), automodération (mode simulation), anti-raid (alerte seule par défaut), journaux et exports, rôles et rôles temporaires, tickets avec transcription, embeds / annonces programmées / bienvenue / panneaux de rôles / sondages, configuration, gestion des accès, fiche membre à 10 onglets (activité, chronologie, rôles, notes), journal d'audit append-only, statistiques du staff, automatisations (alertes seules), rétention et effacement des données ([détails](docs/user-data.md)).
- **Pile** : TypeScript strict, discord.js v14, Fastify (REST + WebSocket), PostgreSQL + Prisma, Next.js + Tailwind, Docker Compose (derrière Nginx Proxy Manager).
- **Principes** : une seule logique métier (les routes et commandes sont de fins adaptateurs), permissions centralisées + hiérarchie vérifiée partout, DM individuels et limités, secrets uniquement dans l'environnement, aucune donnée factice.

## Démarrage rapide
1. [Créer l'application Discord](docs/discord-developer-portal.md) et [configurer OAuth2](docs/oauth2.md)
2. [Inviter le bot](docs/install-bot.md)
3. [Développement local](docs/development.md) ou [Production](docs/production.md)

## Documentation
[Modules](docs/modules.md) · [Permissions et intents](docs/permissions-intents.md) · [API](docs/api.md) · [Sauvegarde et restauration](docs/backup-restore.md)

## Vérifier
```powershell
pnpm check                 # types, lint, tests (dont la matrice de permissions)
pnpm --filter web build
pnpm commands:deploy --dry-run
```
