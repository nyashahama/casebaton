#!/bin/sh
# Bring the schema up to date, grant the service login its access and apply the site
# profile. Safe to rerun after an upgrade: each step keeps what is already there.
set -eu
casebaton-migrate up
psql -X -q -v ON_ERROR_STOP=1 -v runtime_role=casebaton_app -f /opt/casebaton/db/grant_runtime.sql > /dev/null
if [ -f /run/secrets/site_profile ]; then
    casebaton-migrate provision /run/secrets/site_profile
else
    echo "No site profile mounted; skipped provisioning."
fi
