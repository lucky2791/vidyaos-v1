#!/bin/sh
# Nightly Postgres backup with 14-day retention. Cron: 30 1 * * * /opt/vidyaos/backend/deploy/backup.sh
set -eu
DIR=${BACKUP_DIR:-/var/backups/vidyaos}
mkdir -p "$DIR"
FILE="$DIR/vidyaos-$(date +%Y%m%d-%H%M).dump"
if command -v docker >/dev/null 2>&1 && docker compose -f /opt/vidyaos/backend/deploy/docker-compose.yml ps db >/dev/null 2>&1; then
  docker compose -f /opt/vidyaos/backend/deploy/docker-compose.yml exec -T db pg_dump -U vidya_owner -Fc vidyaos > "$FILE"
else
  pg_dump -Fc "${DATABASE_URL:?set DATABASE_URL}" > "$FILE"
fi
find "$DIR" -name 'vidyaos-*.dump' -mtime +14 -delete
echo "backup written: $FILE"
