#!/bin/sh
# Drops and rebuilds a local development database. Refuses anything that is not on this machine.
set -eu
URL="${DATABASE_URL:-postgres://fettle:fettle@localhost:5432/fettle_dev}"
case "$URL" in *@localhost*|*@127.0.0.1*) ;; *) echo "Refusing: $URL is not local" >&2; exit 1 ;; esac
psql "$URL" -q -v ON_ERROR_STOP=1 -c "set client_min_messages to warning" -c "drop schema public cascade" -c "create schema public" -c "drop schema if exists drizzle cascade"
npm run -s db:migrate
npm run -s db:seed
