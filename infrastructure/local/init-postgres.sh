#!/bin/sh
set -eu
. /setup/database-schemas.sh

: "${FLYWAY_PASSWORD:?missing migration password}"

password_variable() {
  case "${CIRCLEUP_DB_ROLE_MODE:-local}" in
    local) printf 'AGENT%s_PASSWORD\n' "$2" ;;
    staging) printf 'DB_%s_PASSWORD\n' "$(printf '%s' "$1" | tr '[:lower:]' '[:upper:]')" ;;
    *) return 1 ;;
  esac
}

# Check all required input before opening the transaction.
circleup_schemas | while read -r service schema agent; do
  password_var=$(password_variable "$service" "$agent")
  if [ -z "$(printenv "$password_var")" ]; then
    printf 'Missing required PostgreSQL credential: %s\n' "$password_var" >&2
    exit 1
  fi
done

{
  cat <<'SQL'
\getenv owner_password FLYWAY_PASSWORD
BEGIN;
CREATE ROLE circleup_migrator LOGIN PASSWORD :'owner_password';
REVOKE ALL ON DATABASE :"database" FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT, CREATE ON DATABASE :"database" TO circleup_migrator;
SQL

  # Only the migrator owns schemas. CREATE on this database also supports Expense V1.
  circleup_schemas | while read -r service schema agent; do
    role=$(circleup_db_role "$service" "$agent")
    password_var=$(password_variable "$service" "$agent")
    printf '\\getenv runtime_password %s\n' "$password_var"
    printf "SELECT format('CREATE ROLE %%I LOGIN PASSWORD %%L', '%s', :'runtime_password') WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '%s') \\gexec\n" "$role" "$role"
    printf 'GRANT CONNECT ON DATABASE :"database" TO %s;\n' "$role"
    printf 'CREATE SCHEMA %s AUTHORIZATION circleup_migrator;\n' "$schema"
  done
  printf 'COMMIT;\n'
} | psql -X --set ON_ERROR_STOP=1 --set "database=$POSTGRES_DB" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB"
