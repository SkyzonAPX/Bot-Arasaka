# Inviter le bot sur le serveur

URL d'invitation (remplacez `CLIENT_ID`) :

```
https://discord.com/oauth2/authorize?client_id=CLIENT_ID&scope=bot%20applications.commands&permissions=1099931151382
```

Permissions demandées (aucune n'est `Administrator`) :

| Permission | Utilisée pour |
|---|---|
| View Channels, Send Messages, Embed Links, Read Message History | réponses, journaux, panneaux, annonces |
| Manage Messages | purge, suppression automod, suppression de messages |
| Kick Members, Ban Members | commandes `/mod kick/ban/softban` |
| Moderate Members | timeouts |
| Manage Nicknames | changement de pseudo |
| Move Members | déconnexion vocale |
| Manage Roles | rôles, rôles temporaires, panneaux de rôles |
| Manage Channels | verrouillage, salons de tickets, mode lent |

**Après l'invitation, deux réglages indispensables :**

1. Placez le rôle du bot **au-dessus** de tous les rôles qu'il doit gérer (Paramètres du serveur → Rôles). Le bot ne peut agir que sur des membres/rôles situés sous lui ; les actions sont refusées avec un message clair sinon.
2. Déployez les commandes : `pnpm commands:deploy` (ou `pnpm commands:deploy --dry-run` pour valider sans envoyer).
