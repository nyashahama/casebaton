#!/bin/sh
# Prepare deploy/ on the server: random database passwords, private folders and a .env
# to fill in. Rerunning keeps existing secrets and data.
set -eu
cd "$(dirname "$0")"
umask 077
mkdir -p secrets data/postgres data/journal
chmod 700 secrets data data/postgres data/journal

secret() { [ -s "secrets/$1" ] || head -c 32 /dev/urandom | base64 | tr -d '/+=\n' > "secrets/$1"; }
secret postgres_password
secret owner_password
secret app_password
# libpq uses the same administrator login for database dumps and replication.
{
    printf '*:*:*:postgres:'
    sed -e 's/\\/\\\\/g' -e 's/:/\\:/g' secrets/postgres_password
    printf '\n'
} > secrets/backup.pgpass
printf '*:*:casebaton:casebaton_owner:%s\n' "$(cat secrets/owner_password)" > secrets/owner.pgpass
printf '*:*:casebaton:casebaton_app:%s\n' "$(cat secrets/app_password)" > secrets/app.pgpass
# Filled in by hand: the identity provider's client secret and the mail provider's password.
for f in oidc_client_secret smtp_password; do [ -e "secrets/$f" ] || : > "secrets/$f"; done
[ -e secrets/site.json ] || cp ../db/example_site.json secrets/site.json
chmod 600 secrets/*

# The booking journal starts at recovery generation 1. Never reset it after a restore.
[ -e data/journal/generation ] || { echo 1 > data/journal/generation; chmod 600 data/journal/generation; }

if [ ! -e .env ]; then
    sed -e "s/^CASEBATON_UID=.*/CASEBATON_UID=$(id -u)/" -e "s/^CASEBATON_GID=.*/CASEBATON_GID=$(id -g)/" env.example > .env
    echo "Wrote deploy/.env. Fill in the domain, identity provider and mail settings."
fi
echo "Next: put the OIDC client secret in deploy/secrets/oidc_client_secret and edit deploy/secrets/site.json."
