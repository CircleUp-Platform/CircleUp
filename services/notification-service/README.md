# CircleUp Notification Service

Spring Boot `4.2.0` (Java 21) microservice providing authenticated in-app notifications, per-user notification preferences, and an internal gRPC + mTLS ingestion server.

## Ports & Database
- Internal HTTP port: `8092` (routed externally via NGINX Gateway at `/api/notifications`)
- Internal gRPC port: `9092` (never exposed publicly; attached only to `circleup-grpc-net`)
- PostgreSQL database: `circleup_wxgv`
- Isolated schema: `notification_service`
- Migrations: Flyway `V1__create_notification_tables.sql` (`notifications`, `notification_preferences`) and `V2__add_event_and_auth_notifications.sql` (`EVENT_*`, `AUTH_*` types/reference types, `event_events_enabled`, `security_events_enabled`)
- Hibernate mode: `ddl-auto=validate`

## External REST API (`/api/notifications`)
All endpoints require a valid HS256 `ACCESS` JWT verified against Valkey (`<prefix>:tv:<userId>`). Caller identity is derived strictly from the JWT `sub` claim.

- `GET /api/notifications?unreadOnly=false&page=0&size=20` — paginated list of caller's notifications
- `GET /api/notifications/unread-count` — caller's unread notification count
- `PATCH /api/notifications/{id}/read` — mark one owned notification as read (`404` if missing or owned by another user)
- `POST /api/notifications/read-all` — mark all unread notifications for the caller as read
- `GET /api/notifications/preferences` — get caller's preferences (returns defaults if not yet saved)
- `PUT /api/notifications/preferences` — update caller's notification preferences

No public HTTP endpoint exists for creating notifications.

## Internal gRPC + mTLS API (`circleup.notification.v1.NotificationService`)
- Canonical contract: `contracts/proto/circleup/notification/v1/notification_service.proto`
- Service-local copy (for standalone Docker/Maven builds): `services/notification-service/src/main/proto/circleup/notification/v1/notification_service.proto`
- RPC method: `CreateNotification(CreateNotificationRequest) returns (CreateNotificationResponse)`

### Request Fields (`CreateNotificationRequest`)
- `recipient_user_id` (`string`, required UUID)
- `actor_user_id` (`string`, optional UUID)
- `type` (`NotificationType`, required — `GROUP_*`, `EXPENSE_*`, `SETTLEMENT_RECORDED`, `CALL_*`, `REPORT_*`, `EVENT_*`, `AUTH_*`)
- `title` (`string`, required, max 160 chars)
- `body` (`string`, required, max 500 chars)
- `reference_type` (`NotificationReferenceType`, optional: `GROUP`, `INVITATION`, `EXPENSE`, `SETTLEMENT`, `CALL`, `REPORT`, `EVENT`, `AUTH`)
- `reference_id` (`string`, optional UUID)
- `group_id` (`string`, optional UUID)
- `dedup_key` (`string`, optional, max 180 chars)

### Response Fields (`CreateNotificationResponse`)
- `outcome`: `CREATED`, `DEDUPLICATED`, or `SUPPRESSED_BY_PREFERENCE`
- `notification_id`: UUID string when `CREATED` or `DEDUPLICATED`
- `created_at`: ISO-8601 timestamp when `CREATED` or `DEDUPLICATED`
- `message`: non-sensitive summary

### Configuration
| Env Var | Default | Purpose |
| --- | --- | --- |
| `NOTIFICATION_GRPC_SERVER_ENABLED` | `false` | Enables the Netty gRPC server (`true` only after server certs are provisioned) |
| `NOTIFICATION_GRPC_SERVER_PORT` | `9092` | Internal gRPC listen port |
| `NOTIFICATION_GRPC_TLS_ENABLED` | `true` | TLS 1.3/1.2 + `ClientAuth.REQUIRE` (plaintext forbidden in `prod`) |
| `NOTIFICATION_GRPC_SERVER_CERT_CHAIN_PATH` | `/run/secrets/grpc/notification-server.crt` | Server certificate chain |
| `NOTIFICATION_GRPC_SERVER_PRIVATE_KEY_PATH` | `/run/secrets/grpc/notification-server.key` | Server private key |
| `NOTIFICATION_GRPC_TRUST_CERT_PATH` | `/run/secrets/grpc/ca.crt` | Trusted CA certificate |
| `NOTIFICATION_GRPC_ALLOWED_CLIENTS` | `circleup-group,circleup-expense,circleup-call,circleup-report,circleup-event,circleup-auth` | Allowed client certificate SAN DNS / CN identities |

### mTLS Security & Error Handling
- Enforces TLS 1.3/1.2 with mandatory client certificate verification (`ClientAuth.REQUIRE`).
- `MtlsClientIdentityInterceptor` checks the peer leaf certificate's SAN DNS entries (or CN fallback) against `allowed-clients`.
- Missing/invalid TLS peer cert → `UNAUTHENTICATED`; unauthorized service identity → `PERMISSION_DENIED`.
- Invalid UUID, missing required fields, or unsupported enum values → `INVALID_ARGUMENT`.
- Database or unexpected errors → `INTERNAL` (generic description; errors logged server-side without leaking stack traces or secrets).
- No automatic retries, async queues, or outbox are implemented inside this receiving layer.

## Running Tests
```powershell
..\media-service\mvnw.cmd -f pom.xml test
```
Tests run against an isolated in-memory H2 database in PostgreSQL compatibility mode with Flyway enabled and mocked Valkey stores. Ephemeral self-signed certificates are generated in temp dirs during mTLS tests (no repo certificates are modified).

## Phase 2 & Phase 3 Verified Status (2026-12-27)
- **Permanent Compose Configuration:** Active in root `docker-compose.yml` for all 7 notification-involved services (`notification`, `group`, `expense`, `call`, `report`, `event`, `auth`). Local `.env` enables:
  - `NOTIFICATION_GRPC_SERVER_ENABLED=true`
  - `NOTIFICATION_GRPC_ENABLED=true`
  - `GROUP_SERVICE_TRANSPORT=grpc`
- **Scratch Override Cleanup:** Five obsolete temporary notification scratch override files were retired/deleted; the stack runs independently on permanent `docker-compose.yml` + local `.env`.
- **Database & Runtime Verification:**
  - Flyway `V1` and `V2` applied on `notification_service` (`ok=true`); runtime runs with `SPRING_FLYWAY_ENABLED=false`.
  - Notification gRPC TLS server active on internal port `9092` (`tls=true`).
  - Existing CA and certificates preserved; Auth and Event TLSv1.3 mTLS handshakes to `circleup-notification:9092` verified (`Verify return code: 0 (ok)`).
  - `13/13` Docker containers healthy; Gateway `GET /health` returned `HTTP 200`.
  - `35` notification records preserved across transition and cleanup (`DUP_DEDUP_KEYS=0`, `NON_AUTH_SELF_NOTIFS=0`).
- **Live-Verified Notification Types:**
  - Phase 2: `GROUP_INVITATION`, `EXPENSE_CREATED`, `EXPENSE_UPDATED`, `SETTLEMENT_RECORDED`, `REPORT_DECISION`, `CALL_STARTED`, `CALL_MISSED`
  - Phase 3: `AUTH_ROLE_CHANGED`, `AUTH_PASSWORD_CHANGED`, `EVENT_UPDATED`, `EVENT_CANCELLED`
- **Operational Notes & Deferred Items:**
  - `EVENT_CREATED` remains **deferred** pending approval for `circleup-event` access to `GroupService.ListGroupMemberIds`.
  - Under Render PostgreSQL latency, occasional transient gRPC `DEADLINE_EXCEEDED` errors at the `1500ms` client deadline are handled cleanly by bounded retry and `uk_notifications_dedup_key` deduplication (fail-open; core business operations succeed).
  - Phase 3 completion covers local Docker integration verification only — not a claim of full production readiness or final CircleUp completion. No Git mutations were performed during transition or cleanup.
