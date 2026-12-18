#!/bin/bash
# Starts the local test stack (see README). Run from anywhere; expects bin/, postgrest.conf, gotrue.env next to it.
S="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$S/.." && pwd)"
up() { (echo > /dev/tcp/127.0.0.1/$1) 2>/dev/null; }
up 54322 || su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /var/lib/postgresql/tbp-test -o '-p 54322 -c listen_addresses=127.0.0.1 -k /tmp' -l /tmp/tbp-pg.log -w start" >/dev/null
up 2525 || (cd $S && nohup node smtp-sink.js > smtp.log 2>&1 &)
up 3000 || (cd $S/bin && nohup ./postgrest $S/postgrest.conf > $S/postgrest.log 2>&1 &)
up 9999 || (cd $S/bin && set -a && . $S/gotrue.env && set +a && nohup ./auth serve > $S/gotrue.log 2>&1 &)
up 54321 || (cd $S && nohup node proxy.js > proxy.log 2>&1 &)
up 8080 || (cd $S && nohup node static-server.js "$REPO" 8080 > static.log 2>&1 &)
sleep 4; for p in 54322 3000 9999 2525 54321 8080; do up $p && echo -n "$p:up " || echo -n "$p:DOWN "; done; echo
