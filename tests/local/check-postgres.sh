#!/usr/bin/env bash
# Verify a disposable project's real Flyway migrations and least-privilege grants.
set -euo pipefail
cd "$(dirname "$0")/../.."
project="circleup-db-check-$(openssl rand -hex 5)"
mode=${1:-local}
case "$mode" in local|staging) ;; *) printf '%s\n' 'Use local or staging.' >&2; exit 2 ;; esac
umask 077
fixture=$(mktemp -d)
compose=(docker compose -f compose.local.yaml -p "$project")
trap '"${compose[@]}" down --volumes >/dev/null; rm -rf -- "$fixture"' EXIT
if [[ "$mode" == staging ]]; then
  openssl req -x509 -newkey rsa:2048 -noenc -days 1 -subj '/CN=CircleUp CI PostgreSQL CA' \
    -keyout "$fixture/ca.key" -out "$fixture/ca.crt" 2>/dev/null
  openssl req -new -newkey rsa:2048 -noenc -subj '/CN=postgres' \
    -keyout "$fixture/server.key" -out "$fixture/server.csr" 2>/dev/null
  printf '%s\n' 'subjectAltName=DNS:postgres' 'extendedKeyUsage=serverAuth' > "$fixture/server.ext"
  openssl x509 -req -in "$fixture/server.csr" -CA "$fixture/ca.crt" -CAkey "$fixture/ca.key" \
    -CAcreateserial -days 1 -extfile "$fixture/server.ext" -out "$fixture/server.crt" 2>/dev/null
  chmod 644 "$fixture/ca.crt" "$fixture/server.crt"
  # The staging PostgreSQL Alpine image runs as UID 70.
  sudo chown 70 "$fixture/server.key"
  for role in AUTH USER GROUP EXPENSE EVENT MEDIA CALL REPORT LOCATION NOTIFICATION CHAT; do
    printf 'DB_%s_PASSWORD=%s\n' "$role" "$(openssl rand -hex 24)"
  done > "$fixture/staging.env"
  cat > "$fixture/override.yaml" <<YAML
services:
  postgres:
    env_file:
      - "$fixture/staging.env"
    environment:
      CIRCLEUP_DB_ROLE_MODE: staging
      POSTGRES_DB: circleup_staging
    command: [postgres, -c, ssl=on, -c, ssl_cert_file=/run/server.crt, -c, ssl_key_file=/run/server.key, -c, hba_file=/run/pg_hba.conf]
    volumes:
      - "$fixture/server.crt:/run/server.crt:ro"
      - "$fixture/server.key:/run/server.key:ro"
      - "$PWD/infrastructure/staging/pg_hba.conf:/run/pg_hba.conf:ro"
  migrate:
    environment:
      CIRCLEUP_DB_ROLE_MODE: staging
      FLYWAY_URL: jdbc:postgresql://postgres:5432/circleup_staging?sslmode=verify-full&sslrootcert=/run/postgres-ca.crt
    volumes:
      - "$fixture/ca.crt:/run/postgres-ca.crt:ro"
YAML
  compose+=(-f "$fixture/override.yaml")
fi

"${compose[@]}" up -d --wait postgres
if [[ "$mode" == local ]]; then
  # Simulate an existing local volume initialized before Notification existed.
  "${compose[@]}" exec -T postgres sh -ec '
    psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "DROP SCHEMA notification_service"
  '
fi
"${compose[@]}" run --rm --no-deps migrate
"${compose[@]}" run --rm --no-deps migrate >/dev/null

"${compose[@]}" exec -T -e "PERMISSION_TEST_MODE=$mode" postgres sh -ec '
  export PGPASSWORD="$POSTGRES_PASSWORD"
  if [ "$PERMISSION_TEST_MODE" = staging ]; then
    if PGSSLMODE=disable psql -X -h postgres -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tc "SELECT 1" >/dev/null 2>&1; then
      echo "Staging accepted a plaintext database login." >&2
      exit 1
    fi
    export PGSSLMODE=require
    for service in auth user group expense event media call report location notification chat; do
      password_var="DB_$(printf "%s" "$service" | tr "[:lower:]" "[:upper:]")_PASSWORD"
      PGPASSWORD="$(printenv "$password_var")" psql -X -h postgres -U "cu_$service" -d "$POSTGRES_DB" -Atc "SELECT current_user" | grep -qx "cu_$service"
    done
  fi
  exec psql -X -h postgres -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -v "test_mode=$PERMISSION_TEST_MODE"
' <<'SQL'
SELECT set_config('circleup.permission_test', :'test_mode', false);
DO $$
DECLARE
  expected record;
  relation record;
BEGIN
  CREATE TEMP TABLE expected_access AS
    SELECT schema_name, CASE WHEN current_setting('circleup.permission_test') = 'staging'
        THEN 'cu_' || service_name ELSE 'circleup_agent' || agent::text END AS role_name
    FROM (VALUES
      ('auth', 'auth', 1), ('user_service', 'user', 2), ('group_service', 'group', 2),
      ('expense_service', 'expense', 3), ('event_service', 'event', 3),
      ('media_service', 'media', 4), ('call_service', 'call', 4), ('report_service', 'report', 4),
      ('location_service', 'location', 4), ('notification_service', 'notification', 4), ('chat_service', 'chat', 4)
    ) AS mapping(schema_name, service_name, agent);
  FOR expected IN SELECT * FROM expected_access LOOP
    IF NOT has_schema_privilege(expected.role_name, expected.schema_name, 'USAGE')
        OR has_schema_privilege(expected.role_name, expected.schema_name, 'CREATE')
        OR has_database_privilege(expected.role_name, current_database(), 'CREATE') THEN
      RAISE EXCEPTION 'Incorrect schema privileges for %', expected.schema_name;
    END IF;

    FOR relation IN SELECT c.oid, c.relname, c.relowner FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = expected.schema_name AND c.relkind = 'r' LOOP
      IF pg_get_userbyid(relation.relowner) <> 'circleup_migrator' THEN
        RAISE EXCEPTION 'Unexpected owner for %.%', expected.schema_name, relation.relname;
      END IF;
      IF relation.relname = 'flyway_schema_history' THEN
        IF has_table_privilege(expected.role_name, relation.oid, 'SELECT,INSERT,UPDATE,DELETE') THEN
          RAISE EXCEPTION 'Runtime role can access migration history for %', expected.schema_name;
        END IF;
      ELSIF NOT has_table_privilege(expected.role_name, relation.oid, 'INSERT')
        OR NOT has_table_privilege(expected.role_name, relation.oid, 'SELECT') THEN
        RAISE EXCEPTION 'Missing runtime privileges for %.%', expected.schema_name, relation.relname;
      END IF;
    END LOOP;
    IF to_regclass(format('%I.flyway_schema_history', expected.schema_name)) IS NULL THEN
      RAISE EXCEPTION 'Migration history missing for %', expected.schema_name;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM expected_access AS schema_map
    CROSS JOIN (SELECT DISTINCT role_name FROM expected_access) AS runtime
    WHERE has_schema_privilege(runtime.role_name, schema_map.schema_name, 'USAGE')
      <> (runtime.role_name = schema_map.role_name)
  ) THEN
    RAISE EXCEPTION 'Cross-role schema access differs from the expected mapping';
  END IF;
END
$$;
SQL
