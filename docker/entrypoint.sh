#!/bin/sh
# Runs the server as PUID:PGID (default 1000:1000) so files in /data belong to the NAS user
# that owns the folder. If the container is already started as a non-root user, run as-is.
set -eu

# Health data: no access for other users on the host.
umask 027

if [ "$(id -u)" = "0" ]; then
    PUID="${PUID:-1000}"
    PGID="${PGID:-1000}"
    DATA_DIR="${OPENVITAE_DATA_DIR:-/data}"
    mkdir -p "$DATA_DIR"
    # Only fix ownership when it's wrong, to avoid a slow recursive chown on every start.
    if [ "$(stat -c %u:%g "$DATA_DIR")" != "$PUID:$PGID" ]; then
        echo "entrypoint: giving $DATA_DIR to $PUID:$PGID"
        chown -R "$PUID:$PGID" "$DATA_DIR"
    fi
    exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups -- "$@"
fi

exec "$@"
