# Sauvegarde et restauration

## Sauvegarder
- Linux : `scripts/backup.sh [dossier]` — `pg_dump -Fc` dans `backups/arasaka-<UTC>.dump`, rotation sur les 14 dernières.
- Windows : `.\scripts\backup.ps1`
- Planification (cron, quotidien 03:30) : `30 3 * * * cd /opt/arasaka && scripts/backup.sh /var/backups/arasaka`
- Copiez régulièrement les fichiers **hors du serveur** : ils contiennent des données personnelles (traitez-les comme la base).

## Restaurer
`scripts/restore.sh backups/arasaka-XXXX.dump` — demande de taper `RESTAURER`, arrête le serveur, restaure (`pg_restore --clean --if-exists`), relance.

## Test de restauration
Procédure à rejouer après tout changement de schéma : démarrer une base vide, restaurer le dernier dump, compter les lignes des tables principales et lancer le serveur.

Résultat du dernier test : voir la section « Journal des tests » ci-dessous.

## Journal des tests
| Date | Environnement | Résultat |
|---|---|---|
| 2026-12-07 | PostgreSQL 16 (Docker), base vide `restore_test` | `pg_dump -Fc` puis `pg_restore --clean --if-exists --no-owner` : 33 tables restaurées sur 33, 9 migrations Prisma présentes. Le script `restore.sh` lui-même (arrêt/relance du serveur) n'a pas été exécuté sur la pile de production. |
