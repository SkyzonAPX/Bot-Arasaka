#!/usr/bin/env sh
# Restaure une sauvegarde dans la base du conteneur postgres. Usage : scripts/restore.sh fichier.dump
# ATTENTION : remplace le contenu actuel de la base.
set -eu
[ $# -eq 1 ] || { echo "Usage : $0 fichier.dump" >&2; exit 2; }
printf "Cette opération remplace la base actuelle. Taper RESTAURER pour continuer : "
read -r answer
[ "$answer" = "RESTAURER" ] || { echo "Annulé."; exit 1; }
docker compose stop server
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < "$1"
docker compose start server
echo "Restauration terminée."
