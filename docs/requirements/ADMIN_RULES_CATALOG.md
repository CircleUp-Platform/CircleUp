# CircleUp — Admin Rules Catalog

**Status:** Baseline Documentation — Honest Implementation Audit  
**Architecture Decision:** Per [4-Agent Plan / Rules Service Removal](../../docs/adr/CircleUp_Four_Agent_Four_Sprint_Development_Plan_Rules_Service_Removal_Only.md), there is **no standalone Rule Service**. Domain-specific rules are owned and enforced inside each microservice.

> **Important Distinction:** CircleUp currently implements **fixed code/env validation** and **user/role/report administration**. It does **not** currently implement a dynamic, database-backed, region/organization-scoped Rules Catalog whose changes take effect immediately without a release/redeploy.

---

## Rules Inventory

| Rule ID | Related Req ID(s) | Rule Name | Owning Service | Current Enforcement | Dynamic (No-Release)? | Region / Org Scoped? | Status | Acceptance Criterion / Notes |
|---|---|---|---|---|---|---|---|---|
| **RULE-01** | `ADMIN-02`, `GROUP-01` | Minimum group size | `group-service` | Fixed business rules only (creator is initial member) | **No** | **No** | **Missing** | Define min member threshold (1 vs 2) and server-side rejection test |
| **RULE-02** | `ADMIN-02`, `GROUP-04` | Maximum group size | `group-service` | Not dynamically configurable | **No** | **No** | **Missing** | Reject joins/invites above configured cap; decide grandfathering |
| **RULE-03** | `ADMIN-02` | Minimum registration age | `auth-service` / `user-service` | Not implemented | **No** | **No** | **Missing** | Requires DOB/age capture, privacy review & server-side signup test |
| **RULE-04** | `ADMIN-02` | Maximum registration age | `auth-service` / `user-service` | Not implemented | **No** | **No** | **Missing** | Product decision required (if needed) |
| **RULE-05** | `ADMIN-02`, `GROUP-03` | Minimum group-joining age | `group-service` | Not implemented | **No** | **No** | **Missing** | Depends on RULE-03 age attribute + server-side join check |
| **RULE-06** | `ADMIN-02`, `GROUP-03` | Maximum group-joining age | `group-service` | Not implemented | **No** | **No** | **Missing** | Product decision required |
| **RULE-07** | `ADMIN-02` | Platform feature enable/disable controls | Platform-wide | Env flags only (e.g. `LIVEKIT_ENABLED`, `NOTIFICATION_GRPC_ENABLED`, `AUTH_EMAIL_VERIFICATION_ENABLED`) | **No** (requires restart/env change) | **No** | **Partial** | Runtime Admin UI toggle + immediate propagation test needed |
| **RULE-08** | `ADMIN-02`, `LOC-01..07` | Location sharing feature control | `location-service` (deferred) | N/A | **No** | **No** | **Deferred** | Excluded with Location Service |
| **RULE-09** | `ADMIN-02`, `CALL-01` | Call feature enable/disable control | `call-service` | Env flag `LIVEKIT_ENABLED` (`docker-compose.yml`) | **No** (requires restart) | **No** | **Partial** | Runtime Admin UI toggle not implemented |
| **RULE-10** | `ADMIN-02`, `MEDIA-04` | Image size limit (10 MB) | `media-service` | `MediaUploadProperties` / `MEDIA_IMAGE_MAX_SIZE_BYTES=10485760` | **No** (requires restart) | **No** | **Partial** | Fixed server-enforced env value; dynamic update test not yet applicable |
| **RULE-11** | `ADMIN-02`, `MEDIA-05` | Storage quota per group | `media-service` | Not implemented | **No** | **No** | **Missing** | Per-group byte accounting + server-side upload rejection test |
| **RULE-12** | `ADMIN-02`, `CALL-04` | Maximum call participants | `call-service` | Not implemented | **No** | **No** | **Missing** | Server-side check before issuing LiveKit join token |
| **RULE-13** | `ADMIN-02`, `CALL-05` | Maximum call duration | `call-service` | Not implemented | **No** | **No** | **Missing** | Scheduler/timeout enforcement + LiveKit room termination test |
| **RULE-14** | `ADMIN-02` | Region-specific rules | All services | Not implemented | **No** | **No** | **Missing** | Product decision on region taxonomy & precedence |
| **RULE-15** | `ADMIN-02` | Organization-specific rules | All services | Not implemented | **No** | **No** | **Missing** | Product decision (CircleUp currently models groups, not organizations) |
| **RULE-16** | `ADMIN-02` | Rule changes effective without release | Platform-wide | Not implemented | **No** | **No** | **Missing** | Requires DB-backed policy table, Valkey cache invalidation & admin CRUD/audit API |
| **RULE-17** | `ADMIN-02` | Existing vs new group policy handling | All services | N/A | **No** | **No** | **Product Decision** | Define whether tightened caps apply retroactively or only to new writes/joins |
| **RULE-18** | `ADMIN-01`, `SEC-01` | Admin authorization & audit logging | `auth-service`, `report-service`, etc. | `ROLE_ADMIN` enforced server-side (`@PreAuthorize`) + `AuthAuditService` | N/A | N/A | **Complete** | Unauthorized `ROLE_USER` rejected (`403`) — covered by backend tests |

---

## Phase 1 Implementation Status (2026-12-27)

- **Owner & Schema:** Implemented inside `auth-service` (`auth` schema) — no standalone Rule Service introduced.
- **Migration:** `services/auth-service/src/main/resources/db/migration/V9__add_platform_rules.sql` adds `auth.platform_rules`, `auth.platform_rule_audit_logs`, and 12 safe default `GLOBAL` seed rules (optional caps default to `enabled=false` so existing behavior is preserved).
- **Admin APIs (`/api/admin/rules`, `ROLE_ADMIN` only):**
  - `GET /api/admin/rules` (filters: `category`, `scopeType`, `scopeId`, `enabled`, `search`)
  - `GET /api/admin/rules/{id}`
  - `POST /api/admin/rules`
  - `PUT /api/admin/rules/{id}`
  - `PATCH /api/admin/rules/{id}/status`
  - `GET /api/admin/rules/{id}/history`
  - `GET /api/admin/rules/resolve?ruleKey=&region=&organizationId=`
- **Resolution & Immediate Updates:** Precedence is `ORGANIZATION > REGION > GLOBAL` (enabled rules only). Short-TTL (`15s`) atomic snapshot cache is invalidated immediately on every create/update/toggle — zero service restart required. DB outage during rule evaluation fails closed (`503 RULES_UNAVAILABLE`).
- **Admin Portal UI:** Implemented at `/rules` (`frontend/admin-portal/src/features/rules/`).
- **Currently Enforced Server-Side:**
  - `auth-service`: `feature.registration.enabled` (`AuthService.register(...)`)
  - `group-service`: `group.size.max` (`InvitationService.acceptInvitation(...)` under group write lock), `group.size.min` (`GroupService.removeMember(...)` / `leaveGroup(...)` under group write lock)
  - `media-service`: `media.image.max_size_bytes` and `media.group.storage_quota_bytes` (`MediaService.initiateUpload(...)` counting `PENDING` + `READY` bytes before MinIO presigned URL creation)
  - `call-service`: `feature.calls.enabled` (`CallService.startCall(...)`), `call.participants.max` (`CallService.acceptCall(...)` under call session write lock), `call.duration.max_minutes` (`CallService.enforceMaxCallDuration()` swept by `CallRingTimeoutScheduler`)
- **Internal Rule Resolution Contract:** `GET /internal/rules/resolve?ruleKey=&region=&organizationId=` on `auth-service` (never exposed via NGINX Gateway), authenticated via constant-time `X-Internal-Service-Token` + strict `X-Caller-Service` per-key allowlist (`503` fail-closed if token missing or Auth unreachable). Each service caches resolved values for `15s` via `HttpPlatformRuleClient` (no restart needed).
- **Remaining Gaps / Limitations:**
  - Age rules (`user.registration.min_age/max_age`, `group.join.min_age/max_age`) remain **un-enforced** because `user-service` currently stores no trustworthy date-of-birth attribute.
  - Region/organization runtime context propagation is supported in the API/resolver (`ORGANIZATION > REGION > GLOBAL`) but services currently pass `null` until region/org fields are modeled.
  - Runtime enablement requires setting `INTERNAL_RULES_SERVICE_TOKEN` and `circleup.rules.enabled=true` (`CIRCLEUP_RULES_ENABLED=true`) in deployment config and recreating the 4 services. Live PostgreSQL `V9` migration/Docker E2E has **not** yet been executed.

---

## Product Decisions Required Before Implementing Dynamic Rules
1. Confirm whether **dynamic no-release rules** are required for final acceptance or whether environment-configured limits satisfy the adjusted web-first scope.
2. Confirm exact numeric defaults for `minGroupSize`, `maxGroupSize`, `min/maxAge`, `groupStorageQuotaBytes`, `maxCallParticipants`, and `maxCallDuration`.
3. Confirm whether **regions** and **organizations** are in scope (neither entity exists in the current schema).
4. Confirm grandfathering behavior when a limit is lowered below an existing group's current usage/size.
