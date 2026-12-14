#!/bin/sh
# Container entrypoint (Cloud Run).
# 1. Restore the database from Cloud Storage if this instance has none yet
#    (every cold start: Cloud Run disks are empty).
# 2. Run the app under Litestream, which streams every change back to the
#    bucket and flushes on shutdown (SIGTERM) before exiting.
set -eu

: "${LITESTREAM_BUCKET:?LITESTREAM_BUCKET must be set}"

litestream restore -config /etc/litestream.yml -if-db-not-exists -if-replica-exists "$DATABASE_PATH"

exec litestream replicate -config /etc/litestream.yml -exec "node build"
