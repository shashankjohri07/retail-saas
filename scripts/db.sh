#!/usr/bin/env bash
# Project-local PostgreSQL in .data/pg on port 5433. Nothing system-wide is changed.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "$1" = stop ]; then pg_ctl -D .data/pg stop; exit; fi
if [ ! -d .data/pg ]; then
  mkdir -p .data
  initdb -D .data/pg -U postgres --auth=trust >/dev/null
fi
pg_ctl -D .data/pg status >/dev/null || pg_ctl -D .data/pg -l .data/pg.log -o "-p 5433 -c listen_addresses=127.0.0.1 -k ''" -w start
for db in retail retail_test; do
  psql -h 127.0.0.1 -p 5433 -U postgres -tAc "select 1 from pg_database where datname='$db'" | grep -q 1 || createdb -h 127.0.0.1 -p 5433 -U postgres "$db"
done
