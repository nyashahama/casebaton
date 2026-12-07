#!/bin/sh
# PostgreSQL acknowledges an archive after its bytes and directory entry reach storage.
set -eu
umask 077
source=$1
name=$2
spool=${CASEBATON_WAL_SPOOL:-/var/lib/casebaton-wal}
case "$name" in
  ''|.*|*[!A-Za-z0-9.]*) exit 2 ;;
esac
[ -d "$spool" ]
destination="$spool/$name"
if [ -e "$destination" ]; then
  cmp -s "$source" "$destination"
  sync -f "$spool"
  exit
fi

incoming=$(mktemp "$spool/.incoming.XXXXXX")
trap 'rm -f -- "$incoming"' EXIT
cp -- "$source" "$incoming"
sync -f "$incoming"
if ! ln -- "$incoming" "$destination"; then
  cmp -s "$incoming" "$destination"
fi
sync -f "$spool"
