#!/bin/sh
set -eu
umask 077
: "${BACKUP_DIR:?Set an encrypted backup destination}"
: "${PGDATABASE:?Set database name or service via PostgreSQL environment}"
days=${BACKUP_RETENTION_DAYS:-30}
case "$days" in ''|*[!0-9]*|0) exit 2;; esac
[ "$days" -le 3650 ] || exit 2
mkdir -p "$BACKUP_DIR"
tmp=$(mktemp "$BACKUP_DIR/.castcall-XXXXXXXX")
trap 'rm -f "$tmp"' EXIT
pg_dump --format=custom --no-owner --no-acl --file="$tmp"
pg_restore --list "$tmp" >/dev/null
dest="$BACKUP_DIR/castcall-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump"
mv "$tmp" "$dest"
find "$BACKUP_DIR" -type f -name 'castcall-*.dump' -mtime "+$days" -delete
