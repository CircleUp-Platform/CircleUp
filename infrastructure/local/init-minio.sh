#!/bin/sh
set -eu

mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
mc mb --ignore-existing local/circleup-media
mc admin policy create local circleup-media-local /setup/media-policy.json
if ! mc admin user info local "$MINIO_ACCESS_KEY" >/dev/null 2>&1; then
  mc admin user add local "$MINIO_ACCESS_KEY" "$MINIO_SECRET_KEY" >/dev/null
fi
if ! mc admin user info local "$MINIO_ACCESS_KEY" | grep -q '^PolicyName:.*circleup-media-local'; then
  mc admin policy attach local circleup-media-local --user "$MINIO_ACCESS_KEY" >/dev/null
fi
