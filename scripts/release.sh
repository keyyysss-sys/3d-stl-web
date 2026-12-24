#!/bin/sh
# Run once per deploy, from the worker image, before the new site and workers start.
# Every step is safe to repeat: it adds what is missing and leaves the rest alone.
set -e
cd "$(dirname "$0")"
node dist/migrate.js
node dist/seed-reference.js
node dist/build-profiles.js --from orca-source
node dist/publish-originals.js
