# Déploiement en production (VPS + Nginx Proxy Manager)

1. Serveur Linux avec Docker + plugin Compose, ports 80/443 ouverts, un nom de domaine pointant dessus.
2. `git clone` le dépôt, puis `cp .env.example .env` et renseignez : jetons Discord, `OWNER_DISCORD_IDS`, `SESSION_SECRET` (`openssl rand -base64 48`), `POSTGRES_PASSWORD` (long et aléatoire), `PUBLIC_URL=https://arasaka.example.com`.
3. Déclarez `https://arasaka.example.com/api/v1/auth/callback` dans le portail Discord.
4. `docker compose up -d --build` : PostgreSQL → serveur (applique `prisma migrate deploy` puis démarre API + bot) → web. Le HTTPS est géré par votre Nginx Proxy Manager (NPM).
5. Dans NPM, créez un **Proxy Host** `arasaka.example.com` → `http://<hôte>:3000`, puis dans **Custom locations** ajoutez `/api/` → `http://<hôte>:4000`. Cochez **Websockets Support** (obligatoire pour le temps réel), activez SSL (Let's Encrypt) et Force SSL.
   - `<hôte>` = `127.0.0.1` si NPM tourne directement sur la machine ; si NPM est dans Docker, rattachez `web` et `server` à son réseau (`networks: [default, proxy]` avec `proxy` en `external: true`) et utilisez les noms `web` / `server`.
6. `docker compose exec server pnpm commands:deploy` pour enregistrer les commandes.
7. Vérifiez : `curl https://arasaka.example.com/api/v1/health` → `{"status":"ok"}`.

**Mises à jour** : `git pull && docker compose up -d --build` (les migrations s'appliquent au démarrage). Faites une [sauvegarde](backup-restore.md) avant.
**Sécurité** : le `.env` n'est lu que par Docker ; PostgreSQL n'est exposé à aucun port de l'hôte ; `web` et `server` ne publient aucun port sur l'hôte : ils ne sont joignables que par NPM via son réseau Docker. Ne publiez jamais le port 4000 sans proxy devant (l'API fait confiance à `X-Forwarded-For`).
**Journaux** : `docker compose logs -f server`.
