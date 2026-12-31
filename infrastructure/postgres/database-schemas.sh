# shellcheck shell=sh
# Service directory prefix, PostgreSQL schema, and existing local agent number.
circleup_schemas() {
  printf '%s\n' \
    'auth auth 1' 'user user_service 2' 'group group_service 2' \
    'expense expense_service 3' 'event event_service 3' \
    'media media_service 4' 'call call_service 4' 'report report_service 4' \
    'location location_service 4' 'notification notification_service 4' 'chat chat_service 4'
}

circleup_db_role() {
  case "${CIRCLEUP_DB_ROLE_MODE:-local}" in
    local) printf 'circleup_agent%s\n' "$2" ;;
    staging) printf 'cu_%s\n' "$1" ;;
    *) printf '%s\n' 'Invalid CIRCLEUP_DB_ROLE_MODE.' >&2; return 1 ;;
  esac
}
