# CircleUp

CircleUp is a microservices-based group collaboration and coordination platform built with **Spring Boot (Java 21)**, **React + TypeScript + Vite**, **NGINX**, **PostgreSQL**, **Valkey**, **MinIO**, **LiveKit**, and internal **gRPC + mTLS**.

It brings together group management, invitations, shared expense splitting and settlements, event scheduling and RSVPs, media albums, group audio/video calling, moderation reporting, and in-app notifications behind a single API Gateway.

> **Project Status:** Local development and integration are verified for **9 of 10** planned backend services and both web frontends. **Location Service is still pending implementation.** This repository status reflects local Docker integration verification — **not** full production deployment certification.

---

## Roles

- **Members (`ROLE_USER`):** Register, verify email, manage profile, create/join groups, send/accept invitations, split and settle expenses, create/RSVP to events, upload/browse group media albums, join group audio/video calls, submit moderation reports, and manage in-app notifications.
- **Administrators (`ROLE_ADMIN`):** Access the separate Admin Portal to view dashboards, manage user accounts (status/role), inspect audit logs, review moderation reports, and perform read-only platform oversight across groups, events, media, and calls.

---

## Architecture Overview

```text
Member Web (React/Vite :5173) ──┐
                                ├──► NGINX API Gateway (:8085 -> :8080)
Admin Portal (React/Vite :5174) ┘      │
                                       ├── /api/auth, /api/admin  ──► auth-service (:8081)
                                       ├── /api/users             ──► user-service (:8081)
                                       ├── /api/groups,
                                       │   /api/invitations       ──► group-service (:8083)
                                       ├── /api/expenses          ──► expense-service (:8084)
                                       ├── /api/events            ──► event-service (:8085)
                                       ├── /api/media             ──► media-service (:8087)
                                       ├── /api/reports           ──► report-service (:8090)
                                       ├── /api/calls (+ SSE)     ──► call-service (:8091)
                                       └── /api/notifications     ──► notification-service (:8092)

Internal Networks:
  - circleup-net      (external bridge): Gateway, microservices, Valkey, MinIO, LiveKit
  - circleup-grpc-net (internal only):   mTLS gRPC traffic (TLS 1.3/1.2, ClientAuth.REQUIRE)
      * user-service:9091          (Auth sync, Group directory lookup)
      * group-service:9093         (Expense, Media, Call membership & Call member-list lookup)
      * notification-service:9092  (Group, Expense, Report, Call, Event, Auth producers)
```

- **Shared PostgreSQL with Schema-per-Service Isolation:** Each microservice connects to its own schema (e.g., `auth`, `user_service`, `group_service`, `expense_service`, `event_service`, `media_service`, `call_service`, `report_service`, `notification_service`) with least-privilege runtime DB roles and Flyway migrations.
- **Auth / JWT / Valkey:** Auth Service issues short-lived HS256 access JWTs and HttpOnly refresh cookies. Downstream services validate JWTs and check per-user token versions in **Valkey** (`<prefix>:tv:<userId>`) fail-closed for immediate revocation on logout, password change, role change, or account disable.
- **MinIO:** S3-compatible object storage for Media Service using presigned PUT/GET URLs.
- **LiveKit:** SFU media server (optional Compose profile `livekit`) for real-time group audio/video calls.
- **Notification Service:** Receives post-commit, fail-open gRPC + mTLS notifications with bounded retry (`1500ms` deadline, max `2` attempts) and database-level deduplication (`uk_notifications_dedup_key`).

---

## Service Directory

| Service | Responsibility | Stack | Internal Port | gRPC Port | Status | README |
|---|---|---|---|---|---|---|
| **Auth Service** | Registration, login, JWT/refresh rotation, email verification, password reset, admin user & audit APIs | Java 21, Spring Boot 4.2 | `8081` | Client (`auth-client`) | Complete | [README](services/auth-service/README.md) |
| **User Service** | User profiles, directory lookup, profile sync gRPC server | Java 21, Spring Boot 4.2 | `8081` | `9091` (`user-server`) | Complete | *(missing — see docs gaps)* |
| **Group Service** | Groups, memberships, roles, invitations, membership gRPC server | Java 21, Spring Boot 4.2 | `8083` | `9093` (`group-server`) | Complete | [README](services/group-service/README.md) |
| **Expense Service** | Group expenses, equal/fixed/percentage splits, debt simplification, settlements | Java 21, Spring Boot 4.2 | `8084` | Client (`expense-client`) | Complete | [README](services/expense-service/README.md) |
| **Event Service** | Group events, scheduling validation, RSVPs, admin event oversight | Java 21, Spring Boot 4.2 | `8085` | Client (`event-client`) | Complete | [README](services/event-service/README.md) |
| **Media Service** | Media albums, avatars, presigned MinIO upload/download, cleanup | Java 21, Spring Boot 4.2 | `8087` | Client (`media-client`) | Complete | [README](services/media-service/README.md) |
| **Report Service** | Moderation report submission, rate limiting, admin review & decisions | Java 21, Spring Boot 4.2 | `8090` | Client (`report-client`) | Complete | [README](services/report-service/README.md) |
| **Call Service** | Group-wide calling, SSE incoming ringing, 45s ring timeout, LiveKit tokens | Java 21, Spring Boot 4.2 | `8091` | Client (`call-client`) | Complete | [README](services/call-service/README.md) |
| **Notification Service** | In-app notifications, unread counts, preferences, gRPC + mTLS receiver | Java 21, Spring Boot 4.2 | `8092` | `9092` (`notification-server`) | Complete | [README](services/notification-service/README.md) |
| **Location Service** | Planned location sharing & coordination | TBD | TBD | TBD | **Pending implementation** | — |

**Infrastructure:** NGINX API Gateway (`8080`, host `${GATEWAY_HOST_PORT:-8085}`), Valkey `8.1.3` (`6379`), MinIO (`9000`/`9001`), LiveKit `v1.8.4` (`7880`/`7881`/`7882`, Compose profile `livekit`).

---

## Frontend Applications

| App | Directory | Stack | Dev Port | API Proxy |
|---|---|---|---|---|
| **Member Web** | `frontend/member-web` | React 19, TypeScript 5.9, Vite 8, React Router 7, Axios, `livekit-client` | `5173` | Proxies `/api/*` → `http://localhost:8085` (NGINX Gateway) |
| **Admin Portal** | `frontend/admin-portal` | React 19, TypeScript 5.9, Vite 8, React Router 7, Axios | `5174` | Proxies `/api/*` → `http://localhost:8085` (NGINX Gateway); redirects unauthenticated users to central Member Web login |

---

## Local Setup

### Prerequisites
- **Docker Desktop** (with Compose v2)
- **Java 21** & **Maven 3.9+** (for local backend tests)
- **Node.js 24** & **npm** (for frontend dev/tests)
- **OpenSSL** (for generating local development mTLS certificates)
- External or hosted **PostgreSQL** database accessible from containers (with service schemas created/migrated)

### 1. Environment Configuration
Copy `.env.example` to `.env` and populate your local database credentials, JWT secret, outbox encryption key, Valkey password, MinIO credentials, and mail/LiveKit settings as needed:

```powershell
Copy-Item .env.example .env
```

Never commit `.env` or generated private keys.

### 2. Generate Local mTLS Certificates
Generate the local development CA and all service server/client certificates (including `notification-server`, `report-client`, and `event-client`):

```powershell
# Windows (PowerShell)
.\infrastructure\certs\generate-dev-certs.ps1

# Linux / macOS / WSL2 (Bash)
./infrastructure/certs/generate-dev-certs.sh
```

> **WSL2 / Docker Desktop note:** Service containers run as non-root `appuser` (UID `10001`). Ensure bind-mounted `*-client.key` and `*-server.key` files are readable by UID `10001` (not `0600 root:root`).

### 3. Create External Docker Network
`docker-compose.yml` expects `circleup-net` as an external bridge network:

```powershell
docker network create circleup-net
```

### 4. Start Backend & Infrastructure
```powershell
# Standard stack
docker compose up -d --build

# Include optional LiveKit server for local group calling
docker compose --profile livekit up -d --build
```

Verify health:
```powershell
docker ps --format "table {{.Names}}\t{{.Status}}"
curl.exe http://localhost:8085/health
```

### 5. Start Frontends
```powershell
# Terminal 1 — Member Web (:5173)
cd frontend/member-web
npm install
npm run dev

# Terminal 2 — Admin Portal (:5174)
cd frontend/admin-portal
npm install
npm run dev
```

### 6. Stop Services Safely (Preserving Volumes & Data)
```powershell
docker compose stop
```

---

## Testing & CI

CI workflow: [.github/workflows/ci.yml](.github/workflows/ci.yml)

### Backend Maven Test Matrix (CI command)
Run inside each `services/<service>` directory:
```powershell
mvn -B -ntp test
```
*(If running `auth-service` tests locally with a `.env` override, pass `-DUSER_SERVICE_TRANSPORT=rest`.)*

### Frontend Lint, Test, Build & Audit
Run inside `frontend/member-web` and `frontend/admin-portal`:
```powershell
npm run lint
npm test
npm run build
npm audit --audit-level=high
```

### Infrastructure & Contract Checks
```powershell
# Compose validation (with placeholder secret for CI-style check)
$env:CIRCLEUP_JWT_SECRET="ci-validation-placeholder-not-a-secret"
docker compose --env-file .env.example --profile '*' config --quiet
```

The CI workflow also validates SHA-256 parity across all protobuf copies (`group_service.proto` × 5, `user_service.proto` × 4, `notification_service.proto` × 8), scans for insecure TLS bypass patterns, builds Docker images, and runs Trivy, Gitleaks, Semgrep, and `npm audit`.

> **Note:** Automated backend/frontend tests and local Gateway proxy probes have been executed and passed locally. Interactive authenticated browser testing and a full GitHub Actions runner pass on the latest working tree remain separate verification steps.

---

## Documentation Links

- [Notification Delivery Contract](docs/NOTIFICATION_DELIVERY_CONTRACT.md)
- [Shared JWT Integration](docs/shared-jwt-integration.md)
- [Valkey Integration](docs/valkey-integration.md)
- [Auth API Reference](docs/auth-api-reference.md)
- [Auth Developer Quickstart](docs/auth-developer-quickstart.md)
- [Auth Complete Workflow](docs/auth-service-complete-workflow.md)
- [JWT Compatibility Audit](docs/circleup-jwt-compatibility-audit.md)
- [Expense Service Integration Audit](docs/expense-service-integration-audit.md)
- [Expense Service Security Re-Audit](docs/expense-service-security-reaudit.md)
- [Group Service Runtime Deployment Audit](docs/group-service-runtime-deployment-audit.md)
- [Group Service Final E2E Readiness Report](docs/group-service-final-e2e-readiness-report.md)
- [Media Service Handover](docs/agent4-media-service-handover.md)
- [CI Workflow](.github/workflows/ci.yml)
- Cert Scripts: [generate-dev-certs.ps1](infrastructure/certs/generate-dev-certs.ps1) · [generate-dev-certs.sh](infrastructure/certs/generate-dev-certs.sh)

---

## Current Status & Known Limitations

- **Completed locally (9/10 services + 2 frontends):** Auth, User, Group, Expense, Event, Media, Call, Report, Notification, Member Web, and Admin Portal.
- **Notification Phase 3:** Permanent `docker-compose.yml` wiring is active (`NOTIFICATION_GRPC_SERVER_ENABLED=true`, `NOTIFICATION_GRPC_ENABLED=true`, `GROUP_SERVICE_TRANSPORT=grpc`), Flyway `V1` and `V2` are applied, and `AUTH_ROLE_CHANGED`, `AUTH_PASSWORD_CHANGED`, `EVENT_UPDATED`, and `EVENT_CANCELLED` are live-verified alongside all 7 Phase 2 notification types.
- **Pending:**
  - **Location Service** (under development by its owner; not yet wired into Compose, Gateway, or Member Web).
  - **`EVENT_CREATED` notification** (deferred pending approval for `circleup-event` access to `GroupService.ListGroupMemberIds`).
  - **`REPORT_SUBMITTED` notification** (deferred pending internal admin recipient resolution).
- **Known operational / deployment limitations:**
  - The NGINX Gateway listens on plain HTTP (`:8080`, host `:8085`); production deployments must terminate HTTPS/TLS in front of it with `AUTH_REFRESH_COOKIE_SECURE=true`.
  - Under high remote PostgreSQL latency, occasional transient gRPC `DEADLINE_EXCEEDED` retries occur at the `1500ms` deadline (handled safely via bounded retries and `uk_notifications_dedup_key` deduplication).
  - Documentation still missing for `user-service/README.md`, `frontend/member-web/README.md`, `frontend/admin-portal/README.md`, and production backup/recovery runbooks.
