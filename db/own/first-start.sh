#!/bin/sh
# Runs once, the first time compose.postgres.yaml starts its database. The site gets a login that owns its own tables and nothing
# else. With the all-powerful one, somebody who found a hole in the site could also read files on the server and run programs there.
psql -U postgres -v ON_ERROR_STOP=1 -v secret="$POSTGRES_PASSWORD" <<'SQL'
create role fettle login password :'secret';
create database fettle owner fettle;
-- From now on nobody signs in as the all-powerful one, except from inside this container.
alter role postgres password null;
SQL
