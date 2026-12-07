#!/usr/bin/env sh
# Sauvegarde PostgreSQL (format custom, compressé). Usage : scripts/backup.sh [dossier]
set -eu
DIR="${1:-backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$DIR"
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$DIR/arasaka-$STAMP.dump"
echo "Sauvegarde écrite : $DIR/arasaka-$STAMP.dump"
# Rotation : on garde les 14 plus récentes.
ls -1t "$DIR"/arasaka-*.dump | tail -n +15 | xargs -r rm --
