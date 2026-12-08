#!/bin/bash
# Run from the backup operator's account. PostgreSQL stays on its private socket.
set -euo pipefail
umask 077

mode=${1:-}
if [[ $# != 1 || ! "$mode" =~ ^(logical|base|wal)$ ]]; then
  echo 'Usage: backup.sh logical|base|wal' >&2
  exit 2
fi
tag=${CASEBATON_BACKUP_TAG:?Set a unique backup tag for this facility and cluster}
if [[ ! "$tag" =~ ^[A-Za-z0-9_-]+$ ]]; then
  echo 'Backup tags use letters, digits, hyphens and underscores.' >&2
  exit 2
fi
if [[ ! -f "${RESTIC_PASSWORD_FILE:-}" || ! -s "$RESTIC_PASSWORD_FILE" || ! "$(stat -Lc %a "$RESTIC_PASSWORD_FILE")" =~ ^[46]00$ ]]; then
  echo 'Use a nonempty, owner-only file for the restic password.' >&2
  exit 2
fi

deploy_dir=$(cd "$(dirname "$0")" && pwd)
if [[ ${CASEBATON_BACKUP_DIRECT:-0} == 1 ]]; then
  # The local drill selects a disposable PostgreSQL socket with normal PG settings.
  if [[ ${PGHOST:-} != /* || -n ${PGHOSTADDR:-} || -n ${PGSERVICE:-} ]]; then
    echo 'The direct mode requires an explicit private PostgreSQL socket.' >&2
    exit 2
  fi
  postgres=()
  database=${PGDATABASE:?Set the disposable source database}
else
  database=casebaton
  # Both the logical and replication connections use libpq's owner-only password file.
  postgres=(docker compose --project-directory "$deploy_dir" --env-file "$deploy_dir/.env"
    -f "$deploy_dir/compose.yaml" exec -T
    -e PGHOST=/var/run/postgresql -e PGUSER=postgres -e PGPASSFILE=/run/secrets/backup_pgpass postgres)
fi

case "$mode" in
  logical)
    restic backup --tag "$tag-logical" --stdin-filename casebaton.dump --stdin-from-command -- \
      "${postgres[@]}" pg_dump --no-password --format=custom "$database"
    ;;
  base)
    restic backup --tag "$tag-base" --stdin-filename base.tar --stdin-from-command -- \
      "${postgres[@]}" pg_basebackup --no-password --checkpoint=fast --format=tar --wal-method=fetch --pgdata=-
    ;;
  wal)
    cd "${CASEBATON_WAL_DIR:?Set the host path of this cluster’s WAL spool}"
    if ! compgen -G '[[:xdigit:]][[:xdigit:]]*' >/dev/null; then
      echo 'The archive spool is empty. Check the database archiver before continuing.' >&2
      exit 1
    fi
    restic backup --tag "$tag-wal" --exclude='.incoming.*' .
    ;;
esac
