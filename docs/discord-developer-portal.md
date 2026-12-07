# Créer l'application Discord (Developer Portal)

1. Ouvrez <https://discord.com/developers/applications> → **New Application** → nommez-la (ex. « Arasaka »).
2. **General Information** : notez l'**Application ID** → `DISCORD_CLIENT_ID`.
3. Onglet **Bot** :
   - **Reset Token** → copiez le jeton **une seule fois** → `DISCORD_TOKEN` (fichier `.env`, jamais dans le dépôt ni dans un message).
   - Décochez **Public Bot** (seuls les administrateurs de l'application peuvent l'inviter).
   - **Privileged Gateway Intents** — cochez :
     | Intent | Pourquoi |
     |---|---|
     | **Server Members Intent** | liste des membres, arrivées/départs, hiérarchie de rôles, anti-raid |
     | **Message Content Intent** | automodération (liens, mots interdits, spam) et journal des messages supprimés/modifiés |
   - **Presence Intent** : **à cocher** (activé par défaut, `ENABLE_PRESENCE_INTENT=true`) : statut en ligne des membres sur la fiche. **Si vous ne le cochez pas, le bot refuse de se connecter** (« disallowed intents ») ; dans ce cas mettez `ENABLE_PRESENCE_INTENT=false`. Le texte de l'activité (jeu, musique) n'est jamais enregistré.
4. Onglet **OAuth2** :
   - **Client Secret** → **Reset Secret** → `DISCORD_CLIENT_SECRET`.
   - **Redirects** → ajoutez exactement `<PUBLIC_URL>/api/v1/auth/callback` (voir [oauth2.md](oauth2.md)).
5. Activez le **mode développeur** dans Discord (Paramètres → Avancés), clic droit sur votre serveur → **Copier l'identifiant** → `DISCORD_GUILD_ID` ; clic droit sur votre profil → `OWNER_DISCORD_IDS`.
6. Invitez le bot : [install-bot.md](install-bot.md).

> Si le jeton fuite : *Reset Token* immédiatement, puis mettez à jour `.env` et redémarrez.
