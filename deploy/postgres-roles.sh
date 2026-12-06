#!/bin/sh
# Runs once, when the database cluster is first created. The schema owner runs
# migrations; the service login gets only the grants in db/grant_runtime.sql.
set -eu
owner=$(cat /run/secrets/owner_password)
app=$(cat /run/secrets/app_password)
psql -X -v ON_ERROR_STOP=1 -v owner="$owner" -v app="$app" --username "$POSTGRES_USER" --dbname postgres <<'SQL'
CREATE ROLE casebaton_owner LOGIN PASSWORD :'owner';
CREATE ROLE casebaton_app LOGIN PASSWORD :'app';
CREATE DATABASE casebaton OWNER casebaton_owner;
REVOKE ALL ON DATABASE casebaton FROM PUBLIC;
GRANT CONNECT ON DATABASE casebaton TO casebaton_app;
SQL
