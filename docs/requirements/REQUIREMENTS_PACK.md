# CircleUp — Requirements Pack

**Status:** Draft — Baseline Requirements Documentation (does **not** imply acceptance completion)  
**Authoritative Source:** *Problem Statement - New Joinee 2027.docx* *(not present inside this workspace; requirements below preserve the exact clauses and numerical targets provided in the project audit specification — verify verbatim wording if the `.docx` is later added to the repo).*  
**Implementation Baseline:** `docker-compose.yml`, 9 completed backend microservices, Member Web, Admin Portal, and [4-Agent Development Plan](../../docs/adr/CircleUp_Four_Agent_Four_Sprint_Development_Plan_Rules_Service_Removal_Only.md).

---

## 1. Scope & Explicit Exclusions

### In Scope (Current Phase)
- Member Web application (`frontend/member-web`)
- Admin Portal (`frontend/admin-portal`)
- Microservices backend: Auth, User, Group, Expense, Event, Media, Call, Report, Notification
- API Gateway (NGINX), Valkey, MinIO, LiveKit, internal gRPC + mTLS, Docker Compose, GitHub Actions CI

### Deferred — Intentionally Excluded from Current Scope
| Item | Status | Reason |
|---|---|---|
| **Mobile Member Application** | **Deferred — intentionally excluded from current scope** | Web-first delivery per 4-Agent Plan; no mobile codebase exists in this repository. |
| **Location Service / live location sharing** | **Deferred — intentionally excluded from current scope** | Service is under separate development; not yet integrated into Compose, Gateway, or Member Web (`navItems.ts` marks Location *Coming soon*). |

> Neither deferred item is marked complete, and neither blocks documentation or verification of the in-scope web and backend deliverables.

---

## 2. Project Overview & Goals

CircleUp is a **group-first friends application** that consolidates shared group workflows—group management, invitations, shared expense splitting, event coordination, photo albums, audio/video calling, moderation reporting, and notifications—behind one authenticated API Gateway and web platform.

**Goals:**
1. Let members organize real-world friend groups and shared activities in one place.
2. Provide exact-cent expense splitting, simplified balances, and settlement tracking.
3. Enable real-time group audio/video calling with reliable ringing and lifecycle handling.
4. Provide platform administrators with secure user/group/report oversight and auditable controls.
5. Enforce security boundaries across services (HS256 JWT + Valkey revocation, mTLS gRPC, least-privilege PostgreSQL schemas).

---

## 3. User Roles & Core Journeys

| Role | Description | Key Journeys |
|---|---|---|
| **Member (`ROLE_USER`)** | Standard authenticated participant | Register & verify email → manage profile → create/join group → accept/decline invite → upload/view album media → create/split/settle expenses → create/RSVP to events → start/join/decline group calls → submit reports → read/manage notifications |
| **Group Owner / Group Admin** | Elevated role within a specific group | Invite/remove members → update member roles → update/archive group → manage group events |
| **Platform Administrator (`ROLE_ADMIN`)** | Separate Admin Portal operator | Sign in via central login → inspect dashboard metrics → enable/disable users & change roles → inspect audit logs → resolve/reject moderation reports → read-only oversight of groups, events, media, calls |

---

## 4. Functional Requirements (In-Scope)

### 4.1 Groups (`GROUP-*`)
- **GROUP-01:** Members can create groups.
- **GROUP-02:** Members/owners can invite users by link, phone, or email.
- **GROUP-03:** Invited users can accept or decline invitations.
- **GROUP-04:** Authorized roles can add/remove members; members can leave a group.
- **GROUP-05:** Group ownership can be transferred safely.
- **GROUP-06:** Group actions enforce membership and role authorization server-side.

### 4.2 Images / Media (`MEDIA-*`)
- **MEDIA-01:** Members can upload and share images within groups into shared albums.
- **MEDIA-02:** Thumbnail support for shared images.
- **MEDIA-03:** Authorized members can download shared media.
- **MEDIA-04:** Server-enforced file size limit (10 MB for images).
- **MEDIA-05:** Server-enforced storage quota per group.
- **MEDIA-06:** Access control scoped strictly to group membership; objects stored in S3-compatible storage (MinIO).

### 4.3 Expense Splitting (`EXP-*`)
- **EXP-01:** Members can create, update, and view group expenses.
- **EXP-02:** Support equal split, amount-based (fixed) split, and percentage-based split.
- **EXP-03:** Display who owes whom across group members.
- **EXP-04:** Debt simplification minimizing number of transfers.
- **EXP-05:** Settlement recording and tracking.
- **EXP-06:** Exact-cent arithmetic with deterministic rounding (totals balanced to the cent).

### 4.4 Calls (`CALL-*`)
- **CALL-01:** Group audio and video calling.
- **CALL-02:** Join, leave, and mute controls.
- **CALL-03:** Incoming ringing notification and Accept/Decline lifecycle.
- **CALL-04:** Server-enforced maximum participants per call.
- **CALL-05:** Server-enforced maximum call duration.
- **CALL-06:** Only active group members can receive or join a call.

### 4.5 Events (`EVT-*`)
- **EVT-01:** Members can create, update, and cancel group events with time and place.
- **EVT-02:** Members can RSVP Yes (`GOING`), No (`NOT_GOING`), or Maybe (`MAYBE`).
- **EVT-03:** Scheduled event reminders.
- **EVT-04:** Start/initiate a group call or notify participants for an event.
- **EVT-05:** Update and cancellation notifications to eligible participants (actor excluded).

### 4.6 Admin Portal & Rules (`ADMIN-*`)
- **ADMIN-01:** User, group, report, event, media, call, and audit-log administration for `ROLE_ADMIN`.
- **ADMIN-02:** Configurable platform Rules Catalog (detailed in [ADMIN_RULES_CATALOG.md](ADMIN_RULES_CATALOG.md)) with server-side enforcement, region/org scoping, and effect without a new release.

### 4.7 Notifications & Moderation (`NOTIF-*`, `REPORT-*`)
- **NOTIF-01:** Authenticated user-scoped notification listing, unread count, mark-read/read-all, and preference toggles.
- **NOTIF-02:** Internal-only gRPC + mTLS notification ingestion with deduplication and fail-open post-commit delivery.
- **REPORT-01:** Members can submit moderation reports (rate-limited); admins review and decide with audit trail.

### 4.8 Deferred Requirements
- **LOC-01..07:** Live location sharing, group-scoped visibility, time-limited sharing, one-time pin, stop sharing, map visualization, background mobile location — **Deferred — intentionally excluded from current scope**.
- **MOBILE-01:** Mobile member application — **Deferred — intentionally excluded from current scope**.

---

## 5. Non-Functional Requirements & Performance Targets

| ID | Target | Category | Acceptance Criterion |
|---|---|---|---|
| **PERF-01** | Group join / invite **< 2 seconds** | Performance | Measured p95 latency under benchmark load |
| **PERF-02** | Live location update p95 **< 3 seconds** | Performance | **Deferred** (Location Service excluded from current scope) |
| **PERF-03** | Call connection **< 5 seconds** on typical networks | Performance | Measured time-to-connected across WebRTC clients |
| **PERF-04** | At least **8 call participants** with stable audio | Capacity | Verified multi-participant LiveKit test |
| **PERF-05** | Expense totals **balanced to the cent** | Correctness | Zero rounding drift across equal/fixed/percentage splits |
| **PERF-06** | **10 MB image** shared in **< 5 seconds** on 4G | Performance | Measured upload + visibility under 4G throttling |
| **LOAD-01** | **5,000 concurrent users** | Scalability | Distributed load-test report |
| **LOAD-02** | **500 simultaneous active calls** | Scalability | SFU cluster load-test report |
| **SEC-01** | Strict JWT + Valkey revocation, mTLS gRPC, least-privilege DB schemas, no committed secrets | Security | CI security scans + automated authz tests |

---

## 6. High-Level Acceptance Criteria Summary

A requirement is marked **Complete** only when:
1. Implemented server-side (and UI where applicable) with proper authorization.
2. Covered by automated unit/integration tests **and** verified against the running stack where applicable.
3. Free of known contract drift or security bypasses.

See [REQUIREMENTS_TRACEABILITY_MATRIX.md](REQUIREMENTS_TRACEABILITY_MATRIX.md) for current evidence-backed status per requirement and [ACCEPTANCE_VALIDATION_PLAN.md](ACCEPTANCE_VALIDATION_PLAN.md) for remaining proof needed.
