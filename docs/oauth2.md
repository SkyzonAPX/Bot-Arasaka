# Connexion OAuth2 du tableau de bord

- **Scopes demandés** : `identify` et `guilds` uniquement. Aucun e-mail, aucun droit d'écriture sur le compte.
- **Flux** : *Authorization Code* avec paramètre `state` aléatoire lié à un cookie ; le jeton Discord de l'utilisateur est utilisé une fois pour lire son identité et sa présence sur le serveur, puis jeté.
- **URL de redirection** à déclarer dans le portail : `<PUBLIC_URL>/api/v1/auth/callback`
  - développement : `http://localhost:3000/api/v1/auth/callback`
  - production : `https://arasaka.example.com/api/v1/auth/callback`
  - L'URL doit correspondre **au caractère près** (schéma, hôte, port, pas de slash final).
- **Accès** : se connecter ne suffit pas. L'utilisateur doit être membre du serveur ET avoir un rôle interne (voir [permissions-intents.md](permissions-intents.md)) : soit via un rôle Discord mappé, soit via un accès individuel, soit être propriétaire (`OWNER_DISCORD_IDS`). Sinon : « Accès non autorisé ».
- **Session** : cookie `HttpOnly`, `SameSite=Lax`, `Secure` en production ; jeton CSRF (en-tête `x-csrf-token`) exigé sur toute écriture ; sessions révocables depuis la page *Mon compte*.
