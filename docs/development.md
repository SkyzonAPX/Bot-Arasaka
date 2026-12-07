# Développement local

Prérequis : Node ≥ 24, pnpm 12, Docker.

```powershell
pnpm install
copy .env.example .env        # puis renseigner les variables (voir discord-developer-portal.md)
docker compose -f docker-compose.dev.yml up -d     # PostgreSQL sur localhost:55432
pnpm --filter @arasaka/core exec prisma migrate deploy
pnpm commands:deploy
pnpm dev                       # API + bot sur :4000
pnpm --filter web dev          # tableau de bord sur :3000
```

- **Redirect OAuth2 en dev** : `http://localhost:3000/api/v1/auth/callback` ; `PUBLIC_URL=http://localhost:3000`. Le tableau de bord relaie `/api/*` vers `:4000`.
- **Vérifications** : `pnpm check` (types, lint, ~530 tests dont la matrice de permissions). Les tests utilisent la base de dev avec un schéma isolé par fichier ; aucune connexion à Discord (passerelle simulée).
- **Migrations** : modifier `packages/core/prisma/schema.prisma`, puis
  `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/<horodatage>_<nom>/migration.sql`, `prisma migrate deploy`, `prisma generate` (depuis `packages/core`).
- **Port 55432** : certains Windows réservent des plages de ports (`netsh interface ipv4 show excludedportrange protocol=tcp`) ; changez le port dans `docker-compose.dev.yml`, `.env` et `packages/core/src/testing/testDb.ts` si besoin.

## Architecture

`packages/core` (services, permissions, port `DiscordGateway`) ← `apps/server` (Fastify + discord.js : simples adaptateurs) et `apps/web` (Next.js). Une action de modération passe **toujours** par le même service, que l'appel vienne d'une commande Discord ou du tableau de bord.
