#!/bin/sh
set -eu
. /setup/database-schemas.sh
export FLYWAY_URL="${FLYWAY_URL:-jdbc:postgresql://postgres:5432/circleup_local}"

# Existing local volumes already have migration ownership but may predate a service.
# Staging requires every schema to have been explicitly initialized.
create_schemas=false
if [ "${CIRCLEUP_DB_ROLE_MODE:-local}" = local ]; then
  create_schemas=true
fi

circleup_schemas | while read -r service schema agent; do
  role=$(circleup_db_role "$service" "$agent")
  flyway -user=circleup_migrator -schemas="$schema" -createSchemas="$create_schemas" -cleanDisabled=true \
    -locations="filesystem:/migrations/$service,filesystem:/callbacks" \
    -placeholders.app_schema="$schema" -placeholders.runtime_role="$role" migrate
done
