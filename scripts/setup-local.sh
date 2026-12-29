#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."

for command in docker openssl python3 flock; do
  command -v "$command" >/dev/null || { printf 'Install %s and rerun setup.\n' "$command" >&2; exit 1; }
done
docker compose version --short >/dev/null
docker info --format '{{.ServerVersion}}' >/dev/null

state=.circleup/local
if [[ -L .circleup || -L "$state" ]]; then
  printf '%s\n' 'The local state directory must not be a symlink.' >&2
  exit 1
fi
mkdir -p "$state"
chmod 700 .circleup "$state"
exec 9>"$state/setup.lock"
flock -x 9

if [[ ! -e "$state/.env" ]]; then
  volumes=$(docker volume ls --quiet --filter label=com.docker.compose.project=circleup-local)
  if [[ -n "$volumes" || -e "$state/credentials-created" ]]; then
    printf '%s\n' 'Local credentials are missing. Restore .circleup/local/.env from backup before starting against existing data.' >&2
    exit 1
  fi
fi

python3 - "$state" <<'PY'
import os
import re
import secrets
import sys
import tempfile
from pathlib import Path

state = Path(sys.argv[1])
manifest = state / ".env"
random_keys = (
    "POSTGRES_PASSWORD", "FLYWAY_PASSWORD",
    "AGENT1_PASSWORD", "AGENT2_PASSWORD", "AGENT3_PASSWORD", "AGENT4_PASSWORD",
    "VALKEY_PASSWORD", "CIRCLEUP_JWT_SECRET", "AUTH_EMAIL_OUTBOX_ENCRYPTION_KEY",
    "MINIO_ROOT_USER", "MINIO_ROOT_PASSWORD", "MINIO_ACCESS_KEY", "MINIO_SECRET_KEY",
    "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "AUTH_BOOTSTRAP_ADMIN_PASSWORD",
    "CIRCLEUP_INTERNAL_RULES_SERVICE_TOKEN",
)

def write_env(filename, values):
    target = state / filename
    content = "".join(f"{key}={value}\n" for key, value in values.items())
    if target.is_file() and not target.is_symlink() and target.read_text() == content:
        target.chmod(0o600)
        return
    with tempfile.NamedTemporaryFile(mode="w", dir=state, delete=False) as temp:
        temp.write(content)
    os.replace(temp.name, target)

if manifest.exists():
    if not manifest.is_file() or manifest.is_symlink():
        sys.exit("Expected a regular local credential file.")
    manifest.chmod(0o600)
    entries = [line.partition("=") for line in manifest.read_text().splitlines()]
    values = {key: value for key, separator, value in entries if separator}
    previous_keys = set(random_keys) - {"CIRCLEUP_INTERNAL_RULES_SERVICE_TOKEN"}
    if len(entries) != len(values) or values.keys() not in (set(random_keys), previous_keys) or any(
        not re.fullmatch("[A-Za-z0-9_!]{16,128}", secret) for secret in values.values()
    ):
        sys.exit("Local credentials are incomplete or invalid. Restore the original file.")
    if "CIRCLEUP_INTERNAL_RULES_SERVICE_TOKEN" not in values:
        values["CIRCLEUP_INTERNAL_RULES_SERVICE_TOKEN"] = secrets.token_hex(32)
        write_env(".env", values)
else:
    values = {key: secrets.token_hex(32) for key in random_keys}
    for key in ("MINIO_ROOT_USER", "MINIO_ACCESS_KEY", "LIVEKIT_API_KEY"):
        values[key] = "cu_" + secrets.token_hex(12)
    values["AUTH_BOOTSTRAP_ADMIN_PASSWORD"] = "Aa9!" + secrets.token_hex(24)
    write_env(".env", values)

(state / "credentials-created").touch(mode=0o600)
def subset(*keys):
    return {key: values[key] for key in keys}

write_env("postgres.env", subset("POSTGRES_PASSWORD", "FLYWAY_PASSWORD", *(f"AGENT{i}_PASSWORD" for i in range(1, 5))))
write_env("flyway.env", subset("FLYWAY_PASSWORD"))
write_env("valkey.env", {"VALKEY_USERNAME": "circleup_local", **subset("VALKEY_PASSWORD")})
write_env("jwt.env", subset("CIRCLEUP_JWT_SECRET"))
write_env("rules.env", subset("CIRCLEUP_INTERNAL_RULES_SERVICE_TOKEN"))
write_env("auth.env", subset("AUTH_EMAIL_OUTBOX_ENCRYPTION_KEY", "AUTH_BOOTSTRAP_ADMIN_PASSWORD"))
write_env("event-cache.env", {"REDIS_USERNAME": "circleup_local", "REDIS_PASSWORD": values["VALKEY_PASSWORD"]})
for i in range(1, 5):
    write_env(f"agent{i}.env", {
        "SPRING_DATASOURCE_USERNAME": f"circleup_agent{i}",
        "SPRING_DATASOURCE_PASSWORD": values[f"AGENT{i}_PASSWORD"],
    })
write_env("minio-root.env", subset("MINIO_ROOT_USER", "MINIO_ROOT_PASSWORD"))
write_env("minio-app.env", subset("MINIO_ACCESS_KEY", "MINIO_SECRET_KEY"))
write_env("livekit.env", {"LIVEKIT_KEYS": f"{values['LIVEKIT_API_KEY']}: {values['LIVEKIT_API_SECRET']}"})
write_env("call.env", subset("LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"))
PY

cert_dir="$state/certs"
identities=(group-server user-server notification-server auth-client expense-client media-client call-client location-client event-client report-client)
if [[ ! -d "$cert_dir" || ! -e "$cert_dir/notification-server.crt" ]]; then
  staging=$(mktemp -d "$state/certs.XXXXXX")
  trap 'rm -rf -- "$staging"' EXIT
  if ! bash infrastructure/certs/generate-dev-certs.sh "$staging" >"$staging/openssl.log" 2>&1; then
    printf '%s\n' 'Certificate generation failed. Check the OpenSSL installation.' >&2
    exit 1
  fi
  rm -- "$staging/openssl.log" "$staging/ca.key"
  if [[ -d "$cert_dir" ]]; then
    previous=$(mktemp -d "$state/previous-certs.XXXXXX")
    mv -- "$cert_dir" "$previous/certs"
    printf '%s\n' 'Added Notification identities with a new local CA. Previous certificates were preserved.'
  fi
  mv -- "$staging" "$cert_dir"
  trap - EXIT
fi

for identity in "${identities[@]}"; do
  openssl verify -CAfile "$cert_dir/ca.crt" "$cert_dir/$identity.crt" >/dev/null
  cert_key=$(openssl x509 -in "$cert_dir/$identity.crt" -pubkey -noout)
  private_key_pub=$(openssl pkey -in "$cert_dir/$identity.key" -pubout)
  if [[ "$cert_key" != "$private_key_pub" ]]; then
    printf 'The %s certificate and key do not match. Restore the certificate directory or regenerate it.\n' "$identity" >&2
    exit 1
  fi
  # Docker bind mounts retain file modes. The enclosing host directory is owner-only,
  # and each container gets only its own key and the public CA.
  chmod 444 "$cert_dir/$identity.key"
done

mkdir -p "$state/map-tiles"
for mode in lightweight full; do
  profile=()
  if [[ "$mode" == full ]]; then
    profile=(--profile full)
  fi
  docker compose -f compose.local.yaml "${profile[@]}" config --format json | python3 -c '
import json
import sys

model = json.load(sys.stdin)
services = model["services"]
if model["name"] != "circleup-local" or "migrate" not in services or "postgres" not in services:
    sys.exit("Unset the Compose project or file override and rerun setup.")
backends = [name for name in services if name.endswith("-service")]
expected = 11 if sys.argv[1] == "full" else 4
if len(backends) != expected:
    sys.exit("Unexpected local profile. Unset COMPOSE_PROFILES and rerun setup.")
for name, service in services.items():
    if name in backends:
        database = service.get("environment", {}).get("SPRING_DATASOURCE_URL", "")
        if not database.startswith("jdbc:postgresql://postgres:5432/circleup_local?"):
            sys.exit(f"{name} must use the local PostgreSQL database.")
    for port in service.get("ports", []):
        if port.get("host_ip") != "127.0.0.1" or name in ("postgres", "valkey", "gateway", *backends):
            sys.exit(f"Unexpected host port on {name}.")
    if any(not mount.startswith("/") for mount in service.get("tmpfs", [])):
        sys.exit(f"Invalid tmpfs mount on {name}.")
' "$mode"
done

printf '%s\n' 'Local setup is ready. Run docker compose -f compose.local.yaml up -d (lightweight) or add --profile full (full).'
printf '%s\n' 'Member http://localhost:5173  Admin http://localhost:5174/console  Mailpit http://localhost:8025'
