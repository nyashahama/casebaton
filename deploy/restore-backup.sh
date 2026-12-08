#!/bin/bash
# The operator starts PostgreSQL in isolation after physical files are prepared.
set -euo pipefail
umask 077

snapshot_id() {
  [[ $1 =~ ^[a-f0-9]{64}$ ]]
}

if [[ $# == 0 ]]; then
  echo 'Usage: restore-backup.sh logical SNAPSHOT | pitr BASE_SNAPSHOT WAL_SNAPSHOT NEW_DIRECTORY' >&2
  exit 2
fi

case "$1" in
  logical)
    if [[ $# != 2 ]] || ! snapshot_id "$2"; then
      echo 'Supply one full Restic snapshot ID for the logical restore.' >&2
      exit 2
    fi
    if [[ ${PGHOST:-} != /* || -n ${PGHOSTADDR:-} || -n ${PGSERVICE:-} || ! ${PGDATABASE:-} =~ ^[A-Za-z0-9_]+$ || -z ${PGUSER:-} ]]; then
      echo 'Set the private socket, database and restore user for the fresh cluster explicitly.' >&2
      exit 2
    fi
    empty=$(psql -X -wAtq -v ON_ERROR_STOP=1 --dbname="$PGDATABASE" -c "
      SELECT NOT EXISTS (
        SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
      )
    ")
    if [[ "$empty" != t ]]; then
      echo 'The restore database must be empty.' >&2
      exit 2
    fi
    temp=$(mktemp -d)
    trap 'rm -rf -- "$temp"' EXIT
    restic dump "$2" casebaton.dump > "$temp/casebaton.dump"
    pg_restore --no-password --exit-on-error --single-transaction --dbname="$PGDATABASE" "$temp/casebaton.dump"
    ;;
  pitr)
    if [[ $# != 4 ]] || ! snapshot_id "$2" || ! snapshot_id "$3" || [[ $4 != /* ]]; then
      echo 'Supply full base and WAL snapshot IDs and a new absolute restore directory.' >&2
      exit 2
    fi
    mkdir -m 0700 -- "$4"
    mkdir -m 0700 -- "$4/pgdata" "$4/wal"
    restic dump "$2" base.tar | tar -xf - -C "$4/pgdata"
    restic restore --verify --target "$4/wal" "$3"
    test -f "$4/pgdata/backup_label"
    test -f "$4/pgdata/PG_VERSION"
    touch "$4/pgdata/recovery.signal"
    ;;
  *)
    echo 'Usage: restore-backup.sh logical SNAPSHOT | pitr BASE_SNAPSHOT WAL_SNAPSHOT NEW_DIRECTORY' >&2
    exit 2
    ;;
esac
