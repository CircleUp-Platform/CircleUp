# CircleUp Location Service (`location-service`)

Privacy-preserving, user-controlled, time-limited group location sharing microservice for CircleUp (`server.port=8088`, base path `/api/location`).

- **Sessions only in PostgreSQL:** Stores session lifecycle metadata (`ACTIVE`, `STOPPED`, `EXPIRED`) in the isolated `location_service` schema. **Coordinates are never persisted to PostgreSQL.**
- **Ephemeral coordinates in Valkey/Redis:** Latest coordinates are stored at `<prefix>:live:<groupId>:<userId>` (default `circleup:location:live:<groupId>:<userId>`) with a strict TTL matching remaining session lifetime and deleted immediately on stop or expiration.
- **Real-time updates via WebSocket/STOMP:** Publishes group-scoped events (`LOCATION_UPDATED`, `SESSION_STOPPED`, `SESSION_EXPIRED`) to `/topic/groups.<groupId>.location` with fail-closed JWT + token-version authentication on `CONNECT` and group-membership authorization on `SUBSCRIBE`.

---

## 1. Technology Stack

- **Language & Runtime:** Java 21, Maven Wrapper (`mvnw` / `mvnw.cmd`)
- **Framework:** Spring Boot `4.2.0` (Web MVC, WebSocket/STOMP, Security, Validation, Data JPA, Data Redis, Actuator)
- **Database & Migrations:** PostgreSQL, HikariCP (bounded pool), Hibernate (`ddl-auto=validate`), Flyway (`location_service` schema)
- **Authentication:** Validation-only HS256 JWT via Nimbus (`spring-security-oauth2-jose`) + fail-closed Valkey/Redis token-version validation
- **Group Membership Transport:** gRPC `1.75.0` (with mTLS) or REST fallback, plus `local-dev` stub
- **API Docs (local-dev only):** `springdoc-openapi-starter-webmvc-ui` (`3.3.0`)
- **Testing:** JUnit 5, Spring Boot Test, H2 (PostgreSQL mode), `grpc-inprocess` (57 tests passing)

---

## 2. Required Environment Variables

All names and defaults match [`src/main/resources/application.properties`](src/main/resources/application.properties). Never commit real credentials or secrets.

### Database & Pool
| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `DB_HOST` | No | `localhost` | Shared PostgreSQL host |
| `DB_PORT` | No | `5432` | PostgreSQL port |
| `DB_NAME` | No | `circleup_wxgv` | Shared database name |
| `DB_SSL_MODE` | No | `require` | PostgreSQL SSL mode |
| `LOCATION_DB_URL` | No | Built from `DB_*` | Optional full JDBC URL override (`currentSchema=location_service`) |
| `LOCATION_DB_USERNAME` | **Yes** *(fallback `MEDIA_DB_USERNAME`)* | — | PostgreSQL role for `location_service` |
| `LOCATION_DB_PASSWORD` | **Yes** *(fallback `MEDIA_DB_PASSWORD`)* | — | PostgreSQL password |
| `LOCATION_DB_POOL_NAME` | No | `location-service-hikari` | HikariCP pool name |
| `LOCATION_DB_POOL_MAX_SIZE` | No | `5` | Maximum pool connections |
| `LOCATION_DB_POOL_MIN_IDLE` | No | `1` | Minimum idle connections |
| `LOCATION_DB_POOL_CONNECTION_TIMEOUT_MS` | No | `10000` | Connection timeout (ms) |
| `LOCATION_DB_POOL_IDLE_TIMEOUT_MS` | No | `180000` | Idle timeout (ms) |
| `LOCATION_DB_POOL_MAX_LIFETIME_MS` | No | `300000` | Max connection lifetime (ms) |
| `LOCATION_DB_POOL_KEEPALIVE_TIME_MS` | No | `60000` | Keepalive interval (ms) |

### JWT Configuration (Validation-Only)
| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `CIRCLEUP_JWT_SECRET` | **Yes** *(fallback `JWT_SECRET`)* | — | Shared HS256 secret matching Auth Service (raw UTF-8, `>= 32` bytes) |
| `JWT_ISSUER` | No | `circleup-auth-service` | Expected JWT `iss` claim |
| `AUTH_TOKEN_VERSION_KEY_PREFIX` | No | `circleup:auth` | Prefix for token-version keys (`<prefix>:tv:<userId>`) |

### Valkey / Redis Configuration
| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `VALKEY_HOST` *(fallback `REDIS_HOST`)* | No | `localhost` | Valkey/Redis host |
| `VALKEY_PORT` *(fallback `REDIS_PORT`)* | No | `6379` | Valkey/Redis port |
| `VALKEY_USERNAME` *(fallback `REDIS_USERNAME`)* | No | *(empty)* | Username (if ACL auth enabled) |
| `VALKEY_PASSWORD` *(fallback `REDIS_PASSWORD`)* | No | *(empty)* | Password |
| `VALKEY_SSL_ENABLED` *(fallback `REDIS_SSL_ENABLED`)* | No | `false` | Enable TLS |
| `VALKEY_TIMEOUT` *(fallback `REDIS_TIMEOUT`)* | No | `2s` | Command timeout |
| `VALKEY_CONNECT_TIMEOUT` *(fallback `REDIS_CONNECT_TIMEOUT`)* | No | `2s` | Connect timeout |

### Group Membership Client (`GROUP_SERVICE_TRANSPORT`)
| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `GROUP_SERVICE_TRANSPORT` | No | `rest` | `rest` or `grpc` (overridden by `local-dev` profile stub) |
| `GROUP_SERVICE_URL` | When `rest` | `http://circleup-group:8083` | Base URL for Group Service REST fallback |
| `GROUP_SERVICE_CONNECT_TIMEOUT` | No | `2s` | REST connect timeout |
| `GROUP_SERVICE_READ_TIMEOUT` | No | `3s` | REST read timeout |
| `GROUP_SERVICE_GRPC_TARGET` | When `grpc` | `circleup-group:9093` | Group Service gRPC target |
| `GRPC_TLS_ENABLED` | No | `true` | Enforce mTLS for gRPC |
| `GRPC_CLIENT_CERT_CHAIN_PATH` | When mTLS | *(empty)* | Client TLS certificate chain path |
| `GRPC_CLIENT_PRIVATE_KEY_PATH` | When mTLS | *(empty)* | Client TLS private key path |
| `GRPC_TRUST_CERT_PATH` | When mTLS | *(empty)* | CA certificate path for verifying Group Service |
| `GRPC_SERVER_AUTHORITY_OVERRIDE` | No | *(empty)* | Optional TLS authority override |
| `GROUP_SERVICE_GRPC_DEADLINE` | No | `3s` | Per-RPC deadline |

> **`local-dev` profile:** Activates `LocalDevGroupMembershipClient`, which returns `true` for all membership checks and enables Swagger UI. **Never use `local-dev` in production.**

### Location Session & WebSocket Settings
| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `LOCATION_DEFAULT_DURATION` | No | `60m` | Default session duration when omitted |
| `LOCATION_MIN_DURATION` | No | `5m` | Minimum allowed session duration |
| `LOCATION_MAX_DURATION` | No | `8h` | Maximum allowed session duration |
| `LOCATION_MAX_ACCURACY_METERS` | No | `5000.0` | Maximum accepted GPS accuracy (meters) |
| `LOCATION_MIN_UPDATE_INTERVAL` | No | `2s` | Per-user minimum interval between coordinate updates |
| `LOCATION_REDIS_KEY_PREFIX` | No | `circleup:location` | Key prefix for live coordinate entries |
| `LOCATION_CLEANUP_ENABLED` | No | `true` | Enable scheduled expiration cleanup |
| `LOCATION_CLEANUP_INTERVAL` | No | `1m` | Scheduler fixed delay |
| `LOCATION_CLEANUP_BATCH_SIZE` | No | `100` | Max expired sessions processed per run |
| `LOCATION_WS_ALLOWED_ORIGINS` | No | `http://localhost:5173,http://127.0.0.1:5173` | Exact allowed WebSocket origins (wildcard `*` rejected at startup) |

---

## 3. Database & Flyway

- **Schema:** `location_service` (must be pre-created; `spring.flyway.create-schemas=false`).
- **Validation:** `spring.jpa.hibernate.ddl-auto=validate`, `spring.jpa.open-in-view=false`.
- **Migration:** [`V1__init_location_schema.sql`](src/main/resources/db/migration/V1__init_location_schema.sql) creates `location_share_sessions` with `UNIQUE (group_id, active_user_id)` enforcing at most one active session per user per group.

---

## 4. REST Endpoints

All endpoints require `Authorization: Bearer <accessToken>` (valid HS256 JWT + active Valkey/Redis token version) and group membership. The caller's UUID is always extracted from the JWT `sub` claim — never from the request body or URL.

| Method | Path | Request Body | Response |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/location/groups/{groupId}/sessions/start` | Optional `{"durationMinutes": 60}` | `200 OK` (`LocationShareSessionResponse`) |
| `POST` | `/api/location/groups/{groupId}/sessions/stop` | — | `200 OK` (`LocationShareSessionResponse`) |
| `GET` | `/api/location/groups/{groupId}/sessions/me` | — | `200 OK` (`LocationShareSessionResponse`) |
| `PUT` | `/api/location/groups/{groupId}/coordinates` | `{"latitude": ..., "longitude": ..., "accuracyMeters": ...}` | `200 OK` (`LiveMemberLocationResponse`) |
| `GET` | `/api/location/groups/{groupId}/live` | — | `200 OK` (`GroupLiveLocationsResponse`) |

Common error statuses (unified `ApiErrorResponse` format): `400` (`VALIDATION_ERROR` / `INVALID_REQUEST`), `401` (`UNAUTHORIZED` / `TOKEN_EXPIRED` / `INVALID_TOKEN` / `TOKEN_REVOKED`), `403` (`FORBIDDEN`), `404` (`LOCATION_SESSION_NOT_FOUND`), `429` (`LOCATION_UPDATE_RATE_LIMITED`), `503` (`AUTH_REVOCATION_UNAVAILABLE` / `GROUP_MEMBERSHIP_UNAVAILABLE` / `LOCATION_STORE_UNAVAILABLE`).

---

## 5. WebSocket / STOMP

- **Endpoint:** `/api/location/ws` (exact-origin allowlist via `LOCATION_WS_ALLOWED_ORIGINS`; wildcard `*` is rejected at startup).
- **Broker / App Prefixes:** `/topic` (subscribe) and `/app` (application prefix).
- **Allowed Subscription Destination:** `/topic/groups.<groupId>.location` (exact UUID format only; wildcards and other topics are rejected).
- **Broadcast Event Types:** `LOCATION_UPDATED`, `SESSION_STOPPED`, `SESSION_EXPIRED`.
- **Authentication & Authorization (`StompAuthChannelInterceptor`):**
  - `CONNECT` must include the native STOMP header `Authorization: Bearer <accessToken>`. Validates HS256 JWT (via Nimbus) and fail-closed token version in Valkey/Redis. No JWT tokens in URL query strings.
  - `SUBSCRIBE` requires an authenticated UUID principal and verifies `groupMembershipClient.isGroupMember(groupId, userId)` fail-closed.

---

## 6. Health Check

- **Endpoint:** `GET /actuator/health` is permitted by the service for container health checks; the gateway blocks external access to actuator paths.
- No other actuator endpoints are exposed.

---

## 7. Build & Run

### Run Tests (Linux Docker recommended)
> **Note:** On Windows hosts with Application Control policies blocking `protoc-gen-grpc-java-1.75.0-windows-x86_64.exe`, run Maven inside Linux Docker:

```bash
docker run --rm \
  -v "$(pwd):/workspace" \
  -w /workspace/services/location-service \
  maven:3.9-eclipse-temurin-21 ./mvnw test
```

### Build Docker Image

```bash
cd services/location-service
docker build -t circleup-location-service:1.0 .
```

### Run Standalone Container

```bash
docker run --rm -p 8088:8088 \
  -e DB_HOST=<db-host> \
  -e DB_PORT=5432 \
  -e DB_NAME=circleup_wxgv \
  -e LOCATION_DB_USERNAME=<db-user> \
  -e LOCATION_DB_PASSWORD=<db-password> \
  -e CIRCLEUP_JWT_SECRET=<jwt-secret> \
  -e VALKEY_HOST=<valkey-host> \
  -e VALKEY_PORT=6379 \
  -e GROUP_SERVICE_TRANSPORT=rest \
  -e GROUP_SERVICE_URL=http://<group-service-host>:8083 \
  -e LOCATION_WS_ALLOWED_ORIGINS=http://localhost:5173 \
  circleup-location-service:1.0
```
