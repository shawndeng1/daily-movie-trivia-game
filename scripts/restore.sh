#!/bin/sh
set -eu
: "${PGDATABASE:?Set an empty recovery database}"
test "$#" -eq 1 && test -r "$1"
# Abort before touching a populated recovery target.
test "$(psql -XAt -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p')")" = 0
pg_restore --dbname="$PGDATABASE" --exit-on-error --single-transaction --no-owner --no-acl "$1"
checks=$(psql -XAt -v ON_ERROR_STOP=1 -f "$(dirname "$0")/integrity.sql")
printf '%s\n' "$checks"
printf '%s\n' "$checks" | awk -F '|' 'NF != 2 || $2 != "0" {bad=1} END {exit (bad || NR == 0)}'
