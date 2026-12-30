#!/bin/sh
# Copies the database every night and keeps the copies for 14 days. compose.yaml runs this in a container of its own: the worker
# opens files from strangers and the site talks to the world, so neither of them can touch the copies.
#
#   docker compose exec backup sh /backup.sh now               makes one at once, say before an update
#   docker compose exec backup sh /backup.sh restore <file>    puts one back over what is there: see docs/RUNBOOK.md first
#
# The privacy page says 14 days too, so change both together.
keep=14
cd /backups || exit 1

# At Supabase a copy needs the "session" address, which differs from the usual one only in its port. Like the site itself, always
# encrypt there and always check who answers.
url=$DATABASE_URL
case "$url" in *.supabase.com:*|*.supabase.co:*)
  url=$(printf %s "${url%%\?*}" | sed 's|:6543/|:5432/|')
  cat /etc/ssl/certs/ca-certificates.crt /supabase-roots.crt > /tmp/roots.pem
  export PGSSLMODE=verify-full PGSSLROOTCERT=/tmp/roots.pem
esac

say() { printf '{"level":"%s","msg":"%s","at":"%s"}\n' "$1" "$2" "$(date -u +%FT%TZ)"; }

copy() {
  half=.half-$$
  # Only our own tables: Supabase keeps many of its own beside them. Reading all of it back shows that the copy is whole.
  if (umask 077 && pg_dump "$url" -Fc --no-owner --no-acl -n public -n drizzle -f "$half") && pg_restore -f /dev/null "$half"; then
    mv "$half" "$1"
    say info "copied the database to $1, $(du -h "$1" | cut -f1)"
    # Old ones only go when there is a new one. A day early, because the next look is a day away.
    find . -maxdepth 1 -name '*.dump' -mtime +$((keep - 2)) -delete
  else
    rm -f "$half"
    say error "could not copy the database"
    return 1
  fi
}

# The day changes at midnight in Sydney's winter.
today() { TZ=AEST-10 date "+fettle-%F$1.dump"; }

case "$1" in
  now) copy "$(today _%H%M%S)"; exit ;;
  # All of it or nothing.
  restore) pg_restore -1 --clean --if-exists --no-owner --no-acl -d "$url" "$2" && say info "put back $2"; exit ;;
esac

trap 'exit 0' TERM INT
rm -f .half-*
while :; do
  name=$(today)
  [ -e "$name" ] || copy "$name"
  # Looks again every ten minutes, so a night when the database was away is made up for as soon as it is back.
  sleep 600 & wait $!
done
