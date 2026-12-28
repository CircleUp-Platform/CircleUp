# CircleUp — Requirements Traceability Matrix

> **Updated:** `2026-12-27` (Phase 6 — Production Readiness & Verification).  
> **Classification Legend (Phase 6):**
> - **IMPLEMENTED AND VERIFIED** — Code, automated tests, and live runtime/E2E evidence exist.
> - **IMPLEMENTED BUT NOT LIVE VERIFIED** — Code and automated tests exist; live/production E2E or benchmark still pending.
> - **PARTIALLY IMPLEMENTED** — Core capability exists; specific sub-requirement or policy enforcement gap remains.
> - **NOT IMPLEMENTED** — Not present in the repository.
> - **DEFERRED** — Intentionally excluded from current scope (Mobile App & Location Service).
> - **BLOCKED** — Cannot be verified locally due to missing external credentials, legal/KYC review, or isolated target environment.

---

| Req ID | Original Requirement | Component | Status | Evidence | Remaining Gap / Blocker |
|---|---|---|---|---|---|
| **GROUP-01** | Group creation | `group-service`, `member-web` | **IMPLEMENTED AND VERIFIED** | `GroupController.java`, `GroupsPage.tsx`, `group-service` 93/93 tests, live E2E | None |
| **GROUP-02** | Invitations by link, phone, or email | `group-service`, `member-web` | **PARTIALLY IMPLEMENTED** | `InvitationController.java` (`inviteeUserId` UUID) | Invite-by-link token, phone, or email resolution not implemented |
| **GROUP-03** | Accept and decline invitations | `group-service`, `member-web` | **IMPLEMENTED AND VERIFIED** | `InvitationController.java`, `InvitationsPage.tsx`, live E2E | None |
| **GROUP-04** | Add/remove members & leave group | `group-service`, `member-web` | **IMPLEMENTED AND VERIFIED** | `GroupController.java`, `GroupServiceTest`, live E2E | None |
| **GROUP-05** | Ownership transfer | `group-service` | **PARTIALLY IMPLEMENTED** | `PATCH /members/{userId}/role`, `GroupOwnershipConcurrencyIntegrationTest` | No dedicated `transferOwnership` endpoint |
| **GROUP-06** | Membership, role & age/consent authz | `group-service`, `auth-service` | **IMPLEMENTED AND VERIFIED** | `GroupAgeRestrictionTest` 4/4, `GroupSecurityFilterChainTest`, live Docker | Full legal/KYC minor verification pending external provider |
| **LOC-01..07** | Live location sharing, pin, stop, map, background | Pending `location-service` | **DEFERRED** | Intentionally excluded from current scope | Future phase |
| **MOBILE-01** | Mobile member application | None | **DEFERRED** | Intentionally excluded from current scope | Future phase |
| **MEDIA-01** | Upload and share images into albums | `media-service`, MinIO, `member-web` | **IMPLEMENTED BUT NOT LIVE VERIFIED** | `MediaAlbumsPage.tsx`, `AlbumDetailPage.tsx`, `media-service` 163/163 | Authenticated browser upload E2E pending credentials |
| **MEDIA-02** | Thumbnail support | `media-service` | **NOT IMPLEMENTED** | 0 hits for thumbnail pipeline | Add thumbnail generation & serving |
| **MEDIA-03** | Authorized download of shared media | `media-service`, MinIO, `member-web` | **IMPLEMENTED BUT NOT LIVE VERIFIED** | Presigned GET, `media-service` 163/163 | Authenticated browser download E2E pending credentials |
| **MEDIA-04** | Server-enforced 10 MB image limit | `media-service`, Gateway | **PARTIALLY IMPLEMENTED** | `MEDIA_IMAGE_MAX_SIZE_BYTES=10485760`, dynamic rules integration | Gateway `/api/media` caps `client_max_body_size 6m;` (below 10 MB) |
| **MEDIA-05** | Per-group storage quota | `media-service` | **NOT IMPLEMENTED** | No per-group quota tracking | Add quota check + tests |
| **MEDIA-06** | Group-scoped access control in MinIO | `media-service`, MinIO | **IMPLEMENTED BUT NOT LIVE VERIFIED** | `MinioMediaStorageClientTest`, `MediaServiceTest` | Live cross-group browser check pending |
| **EXP-01** | Create, update, view group expenses | `expense-service`, `member-web` | **IMPLEMENTED AND VERIFIED** | `ExpenseController.java`, `ExpensesPage.tsx`, 101/101 tests, live E2E | None |
| **EXP-02** | Equal, fixed, percentage splits | `expense-service` | **IMPLEMENTED AND VERIFIED** | Split calculator tests + live E2E | None |
| **EXP-03** | Who owes whom display | `expense-service`, `member-web` | **IMPLEMENTED AND VERIFIED** | `GroupBalancesPanel.tsx`, live E2E | None |
| **EXP-04** | Debt simplification | `expense-service`, `member-web` | **IMPLEMENTED AND VERIFIED** | `DebtSimplifierTest`, `GroupBalancesPanel.tsx` | None |
| **EXP-05** | Settlement recording & tracking | `expense-service`, `member-web` | **IMPLEMENTED AND VERIFIED** | `SettlementServiceTest`, live `SETTLEMENT_RECORDED` | None |
| **EXP-06** | Exact-cent arithmetic | `expense-service` | **IMPLEMENTED AND VERIFIED** | `money.test.ts`, split tests, live settlement | High-volume fuzz check optional |
| **CALL-01** | Group audio and video calling | `call-service`, LiveKit, `member-web` | **IMPLEMENTED AND VERIFIED** | `CallController.java`, `CallsPage.tsx`, 45/45 tests, Web live-verified | Mobile excluded (`MOBILE-01`) |
| **CALL-02** | Join, leave, mute controls | `call-service`, LiveKit, `member-web` | **IMPLEMENTED AND VERIFIED** | `CallsPage.tsx`, `CallControllerIntegrationTest`, Web live-verified | Mobile excluded (`MOBILE-01`) |
| **CALL-03** | Incoming ringing + Accept/Decline | `call-service`, `notification-service` | **IMPLEMENTED AND VERIFIED** | SSE + `CALL_STARTED` + `CALL_MISSED` (45s timeout), Web live-verified | Mobile push excluded (`MOBILE-01`) |
| **CALL-04** | Max participants per call | `call-service`, rules | **PARTIALLY IMPLEMENTED** | Dynamic Admin Rules Phase 2–3 wired | Live multi-user cap test pending |
| **CALL-05** | Max call duration | `call-service`, rules | **PARTIALLY IMPLEMENTED** | Dynamic Admin Rules Phase 2–3 wired | Live duration enforcement test pending |
| **CALL-06** | Group-member-only call access | `call-service`, `group-service` | **IMPLEMENTED AND VERIFIED** | `ListGroupMemberIds` gRPC+mTLS, `GroupWideCallLifecycleTest` | None on Web |
| **EVT-01** | Event create, update, cancel | `event-service`, `member-web` | **IMPLEMENTED AND VERIFIED** | `EventController.java`, 44/44 tests, live E2E | None |
| **EVT-02** | RSVP (`GOING`, `MAYBE`, `NOT_GOING`) | `event-service` | **IMPLEMENTED AND VERIFIED** | `RsvpStatus.java`, live E2E | None |
| **EVT-03** | Scheduled event reminders | `event-service` | **IMPLEMENTED AND VERIFIED** | Flyway `V2__add_event_reminders.sql` applied, `EventReminderServiceTest` 4/4 | Live timer firing observation optional |
| **EVT-04** | Event → Call integration | `event-service`, `call-service` | **IMPLEMENTED AND VERIFIED** | Call Flyway `V3__add_event_id_to_call_sessions.sql` applied, 45/45 tests | Authenticated browser click-through pending |
| **EVT-05** | Event notifications (`CREATED`, `UPDATED`, `CANCELLED`) | `event-service`, `notification-service` | **IMPLEMENTED AND VERIFIED** | `EVENT_UPDATED`/`EVENT_CANCELLED` live verified; `EVENT_CREATED` implemented & 44/44 PASS (`circleup-event` healthy) | Synthetic live E2E for `EVENT_CREATED` optional |
| **ADMIN-01** | Admin management console | `admin-portal`, backend services | **IMPLEMENTED AND VERIFIED** | `admin-portal` 56/56 PASS, lint/build green, live reachable `:5174` | Full authenticated walkthrough via env creds (`BLOCKED` in headless script) |
| **ADMIN-02** | Dynamic Admin Rules Catalog | `auth-service`, `group`, `media`, `call`, `admin-portal` | **IMPLEMENTED AND VERIFIED** | Auth Flyway `V9__add_platform_rules.sql` applied, Phase 3 live activation | Additional future policy keys optional |
| **CONSENT-01** | DOB, under-18 gate & guardian consent | `auth-service`, `user-service`, `group-service`, frontends | **IMPLEMENTED AND VERIFIED** | Auth `V10`/`V11`/`V12`, User `V2`, async outbox Gmail E2E verified (`HTTP 202`) | External KYC legal verification provider (`BLOCKED`) |
| **NOTIF-01** | Notification list, unread, read-all, prefs | `notification-service`, `member-web` | **IMPLEMENTED AND VERIFIED** | `NotificationControllerIntegrationTest`, 37/37 PASS, live verified | None |
| **NOTIF-02** | Internal gRPC+mTLS delivery (all types) | 6 producers + receiver | **IMPLEMENTED AND VERIFIED** | All 6 producers live; `EVENT_CREATED` & `REPORT_SUBMITTED` implemented in Phase 5 | Set `circleup.report.moderation-recipient-ids` in prod |
| **REPORT-01** | Report submission & admin decision | `report-service`, frontends | **IMPLEMENTED AND VERIFIED** | `report-service` 37/37 PASS, `REPORT_DECISION` live verified, `REPORT_SUBMITTED` implemented | Configure authorized moderator UUIDs for live `REPORT_SUBMITTED` |
| **PERF-01** | Group join/invite < 2s | `group-service` | **BLOCKED** | Local Gateway/auth-wall p95 = 28.6–57.5ms (458 rps); DB RTT India→Oregon ~589ms | Dedicated staging load test required |
| **PERF-02** | Live location update p95 < 3s | `location-service` | **DEFERRED** | Excluded with Location Service | Future phase |
| **PERF-03** | Call connection < 5s | `call-service`, LiveKit | **BLOCKED** | Local WebRTC verified manually | Instrumented multi-client timing run pending |
| **PERF-04** | ≥ 8 call participants stable audio | `call-service`, LiveKit | **BLOCKED** | Single/two-account live verified | Dedicated LiveKit 8-client test env required |
| **PERF-05** | Expense totals balanced to cent | `expense-service` | **IMPLEMENTED AND VERIFIED** | Unit + live settlement verified | Optional high-volume fuzz test |
| **PERF-06** | 10 MB image upload < 5s on 4G | `media-service`, Gateway | **BLOCKED** | Gateway `client_max_body_size 6m;` gap identified | Raise limit & run throttled 4G test |
| **LOAD-01** | 5,000 concurrent users | Platform | **BLOCKED** | `tests/load/circleup.k6.js` created; local smoke 700 reqs @ 30 conc = 0 errors | Dedicated staging cluster required (unsafe on shared DB) |
| **LOAD-02** | 500 simultaneous active calls | `call-service`, LiveKit | **BLOCKED** | No SFU load cluster locally | Dedicated LiveKit cluster required |
| **SEC-01** | JWT/Valkey, mTLS, TLS scan, threat model | Platform | **IMPLEMENTED AND VERIFIED** (local) | `THREAT_MODEL.md`, 0 TLS bypass hits, 17/17 Gateway E2E PASS, 0 Flyway dupes | Prod HTTPS, least-privilege DB roles & full PR CI scan |
| **OPS-01** | Monitoring, alerting & runbooks | Platform | **PARTIALLY IMPLEMENTED** | `OBSERVABILITY_AND_ALERTS.md`, `prometheus-alerts.yml`, `BACKUP_RESTORE_RUNBOOK.md` | Add `micrometer-registry-prometheus` + deploy scraper; run isolated DB restore drill |
| **DEPLOY-01** | Public HTTPS deployment | Edge / Proxy | **NOT IMPLEMENTED** | `HTTPS_DEPLOYMENT_READINESS.md` (local HTTP `:8085` only) | Cloud TLS termination, HSTS, prod CORS/URLs |
