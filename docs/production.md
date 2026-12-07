# Déploiement en production (VPS + Caddy)

1. Serveur Linux avec Docker + plugin Compose, ports 80/443 ouverts, un nom de domaine pointant dessus.
2. `git clone` le dépôt, puis `cp .env.example .env` et renseignez : jetons Discord, `OWNER_DISCORD_IDS`, `SESSION_SECRET` (`openssl rand -base64 48`), `POSTGRES_PASSWORD` (long et aléatoire), `DOMAIN=arasaka.example.com`, `PUBLIC_URL=https://arasaka.example.com`.
3. Déclarez `https://arasaka.example.com/api/v1/auth/callback` dans le portail Discord.
4. `docker compose up -d --build` : PostgreSQL → serveur (applique `prisma migrate deploy` puis démarre API + bot) → web → Caddy (certificat HTTPS automatique).
5. `docker compose exec server pnpm commands:deploy` pour enregistrer les commandes.
6. Vérifiez : `curl https://arasaka.example.com/api/v1/health` → `{"status":"ok"}`.

**Mises à jour** : `git pull && docker compose up -d --build` (les migrations s'appliquent au démarrage). Faites une [sauvegarde](backup-restore.md) avant.
**Sécurité** : le `.env` n'est lu que par Docker ; PostgreSQL n'est exposé à aucun port de l'hôte ; seul Caddy écoute sur Internet.
**Journaux** : `docker compose logs -f server`.
