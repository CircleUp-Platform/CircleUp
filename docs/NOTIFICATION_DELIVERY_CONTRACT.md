# CircleUp Notification Service — Phase 2 Delivery Contract (Finalized)

**Status:** Finalized for Phase 2A Approval (Documentation Only — No Producer Code Implemented)  
**Scope:** Approved internal delivery contract between CircleUp producer microservices (`group-service`, `report-service`, `expense-service`, `call-service`) and `notification-service` (`circleup.notification.v1.NotificationService/CreateNotification`).  
**Baseline:** Phase 1 gRPC + mTLS receiving side is implemented and live-verified on internal port `9092` (`circleup-grpc-net`).

---

## 1. Final Delivery Architecture

- **Immediate Phase 2 Model:** **Post-commit, fail-open synchronous gRPC + mTLS.**
  - `CreateNotification` is invoked only **after** the originating domain database transaction commits (e.g., via `TransactionSynchronization.afterCommit(...)` or outside the `@Transactional` method boundary).
  - Notification delivery **must never roll back or fail** an already successful core business operation.
  - Producers must not hold database connections or locks open across the gRPC call.
- **Transport:** Existing CircleUp internal gRPC + TLS 1.3/1.2 mTLS network (`circleup-grpc-net`, port `9092`).
- **Authorized Producer Identities:** `circleup-group`, `circleup-expense`, `circleup-call`, `circleup-report`, `circleup-event`, `circleup-auth`.
- **Long-Term Reliability Roadmap:** A database-backed **transactional outbox** with asynchronous delivery and retries is the planned long-term reliability improvement (Phase 3+).
- **No Message Broker:** Do **not** introduce Kafka, RabbitMQ, or another message broker at this stage.
- **Best-Effort Explicitness:** This Phase 2 synchronous model is **best effort and does not guarantee delivery** across extended outages or process crashes between commit and RPC completion.

---

## 2. Recipient Matrix (All Existing Notification Types)

All 11 notification types below exist in `NotificationType` and `V1__create_notification_tables.sql`. Recipient resolution and any fan-out occur in the **producer service**; `notification-service` accepts a single `recipient_user_id` per `CreateNotification` RPC.

| Notification Type | Producer & Verified Trigger Point | Intended Recipient(s) | Actor Excluded? | Status |
| --- | --- | --- | --- | --- |
| `GROUP_INVITATION` | `group-service` · `InvitationService.createInvitation(...)` | Invited user (`invitedUserId`) only | **Yes** (never notify inviter) | **Approved (Phase 2A)** |
| `GROUP_MEMBER_ADDED` | `group-service` · `InvitationService.acceptInvitation(...)` | Newly added member only (**do not** fan out to every existing member by default) | **Yes** (if actor and added member are the same user, send nothing) | **Approved (Phase 2A)** |
| `GROUP_MEMBER_REMOVED` | `group-service` · `GroupService.removeMember(...)` | Removed member (when account can still receive notifications). If an admin removes a member, notify remaining active admins **only** if safely resolvable within existing Group Service data — **do not add a new Group member-list gRPC RPC solely for notifications**. If secondary admin resolution is unsupported/unsafe, document and defer it. | **Yes** | **Approved (Phase 2A, secondary admin notify conditional)** |
| `GROUP_ROLE_CHANGED` | `group-service` · `GroupService.updateMemberRole(...)` | Affected member (`targetUserId`) | **Yes** (if actor == target) | **Approved (Phase 2A)** |
| `EXPENSE_CREATED` | `expense-service` · `ExpenseService.createExpense(...)` | Only users directly involved in the expense or split participants (**no** group-wide fan-out by default). Verify actual model/triggers before implementing; if exact recipients cannot be resolved safely, report as a blocker. | **Yes** | **Approved (Phase 2C, verify model first)** |
| `EXPENSE_UPDATED` | `expense-service` · `ExpenseService.updateExpense(...)` | Only users directly involved in the expense or split participants (**no** group-wide fan-out by default). Verify actual model/triggers before implementing. | **Yes** | **Approved (Phase 2C, verify model first)** |
| `SETTLEMENT_RECORDED` | `expense-service` · `SettlementTransactionService.recordInTransaction(...)` | Directly involved settlement counterparty/counterparties (payer and/or payee), verified against actual model before Phase 2C | **Yes** | **Approved (Phase 2C, verify model first)** |
| `CALL_STARTED` | `call-service` · `CallService.startCall(...)` | Every other active group member returned by internal mTLS `GroupService.ListGroupMemberIds` (restricted to `circleup-call`) | **Yes** (never notify caller) | **Approved (Phase 2D — group-wide calling)** |
| `CALL_MISSED` | `call-service` · `CallService.expireTimedOutInvitations()` | Invited `RINGING` members who never joined or declined before the **45-second** ring timeout (**never** sent on early caller end/cancel) | **Yes** | **Approved (Phase 2D — 45s timeout only)** |
| `REPORT_DECISION` | `report-service` · `ReportService.decideReport(...)` | Original report submitter (`reporterUserId`) | **Yes** (if actor == submitter) | **Approved (Phase 2B)** |
| `EVENT_CREATED` | `event-service` · `EventService.createEvent` | Pending approved member-list RPC access | **Yes** | **Contract Ready (deferred pending `circleup-event` allowlist on `ListGroupMemberIds`)** |
| `EVENT_UPDATED` | `event-service` · `EventService.updateEvent` | Existing RSVP participants (no-op updates suppressed) | **Yes** | **Approved (Phase 3A)** |
| `EVENT_CANCELLED` | `event-service` · `EventService.cancelEvent` | RSVP participants with `GOING` / `MAYBE` status | **Yes** | **Approved (Phase 3A)** |
| `AUTH_PASSWORD_CHANGED` | `auth-service` · `AuthService.changePassword` | Affected account owner (security alert self-notify exception) | No (account owner) | **Approved (Phase 3B)** |
| `AUTH_ROLE_CHANGED` | `auth-service` · `AdminUserService.updateUserRole` | Affected target user (only when role changes) | No (account owner) | **Approved (Phase 3B)** |
| `REPORT_SUBMITTED` | `report-service` · `ReportService.createReport(...)` | Administrator recipients (no internal lookup exists today) | **Yes** | **DEFERRED** (until admin recipient resolution exists; do **not** invent lookup endpoints or query another service's DB directly) |

---

## 3. Actor Exclusion Policy

- **Never notify the actor** about their own user-initiated action (`if (recipientUserId.equals(actorUserId)) skip`).
- **Always populate `actor_user_id`** whenever the initiating user is known.
- For system-generated events, `actor_user_id` may be `null` / empty.
- **Deduplication identity must not rely on actor identity alone** — always anchor on event identity + recipient identity.

---

## 4. Failure Handling and Retry Contract

- **Initial gRPC deadline:** `1500 ms` per RPC attempt.
- **Maximum attempts:** `2` total (`1` initial attempt + `1` retry).
- **Backoff before retry:** `150–250 ms` jittered delay.
- **Retry ONLY on transient codes:**
  - `UNAVAILABLE`
  - `DEADLINE_EXCEEDED`
  - `INTERNAL`
  - `RESOURCE_EXHAUSTED`
- **Do NOT retry on permanent/config/client codes:**
  - `INVALID_ARGUMENT`
  - `UNAUTHENTICATED`
  - `PERMISSION_DENIED`
  - `FAILED_PRECONDITION`
  - `UNIMPLEMENTED`
- **Non-error terminal outcomes (do NOT retry):**
  - `CREATED`
  - `DEDUPLICATED`
  - `SUPPRESSED_BY_PREFERENCE`
- **Safe logging:** Log failures safely with gRPC status code, notification `type`, and `dedup_key` (or non-sensitive correlation ID). Never log secrets, tokens, private keys, or sensitive notification message content.
- **Business isolation:** After exhausting retry attempts (or encountering a non-retryable error), catch and log the failure and return normally so the originating business operation stays successful.

---

## 5. Idempotency Contract

### Verified Existing Notification Service Implementation
- Schema constraint in `V1__create_notification_tables.sql`:
  `CONSTRAINT uk_notifications_dedup_key UNIQUE (dedup_key)` (`VARCHAR(180)`, nullable — multiple `NULL`s permitted, duplicate non-null keys rejected by PostgreSQL).
- Runtime behavior in `NotificationService.createNotificationWithOutcome(...)`:
  1. Checks `notificationRepository.findByDedupKey(normalizedDedupKey)` before inserting.
  2. Executes `saveAndFlush(...)` inside a `REQUIRES_NEW` transaction.
  3. On concurrent `DataIntegrityViolationException`, re-reads the winning row and returns `CreateNotificationOutcome.DEDUPLICATED` with the existing `notification_id`.
- Note: Preference suppression is evaluated before insert and returns `SUPPRESSED_BY_PREFERENCE` (no row persisted).

### Key Construction Rules
- Every producer call must supply a **stable, deterministic `dedup_key`** (`<= 180` characters) derived from the **business event identity and recipient**.
- **Never** generate random UUIDs per retry attempt.
- **Retries must reuse the exact same `dedup_key`.**
- **Distinguish entity identity from event identity:** Repeated updates to the same entity (e.g., `EXPENSE_UPDATED`, `GROUP_ROLE_CHANGED`, `GROUP_MEMBER_REMOVED`) must include an event-specific token (such as the committed update timestamp/version captured *once* per business event and reused on retry) so legitimately separate updates are not collapsed while retries remain idempotent.
- **Proposed format** (to be verified against each domain model before that service's phase):
  ```text
  <event-type>:<stable-entity-id>[:<version-or-timestamp>]:<recipient-user-id>
  ```
- **Do not rely on `actor_user_id` alone** in deduplication keys.

---

## 6. Producer Integration Order

1. **Phase 2A — `group-service`**
   - Types: `GROUP_INVITATION`, `GROUP_MEMBER_ADDED`, `GROUP_MEMBER_REMOVED` (removed member; secondary admin notification only if safely resolvable), `GROUP_ROLE_CHANGED`.
   - Certificate status: `group-server.crt` / `group-server.key` (`CN=circleup-group`, `serverAuth,clientAuth`) already exists and is in Notification Service's allowlist.
2. **Phase 2B — `report-service`**
   - Types: `REPORT_DECISION` only (`REPORT_SUBMITTED` deferred).
   - Certificate blocker: `report-client.crt` / `report-client.key` must be issued by the existing CircleUp CA before Phase 2B live testing.
3. **Phase 2C — `expense-service`**
   - Types: `EXPENSE_CREATED`, `EXPENSE_UPDATED`, `SETTLEMENT_RECORDED` (verify exact domain model & recipient resolution first).
   - Certificate status: `expense-client.crt` / `expense-client.key` (`CN=circleup-expense`) already exists and is in allowlist.
4. **Phase 2D — `call-service`**
   - Types: `CALL_STARTED` (all other active group members via mTLS `GroupService.ListGroupMemberIds`, restricted strictly to `circleup-call`) and `CALL_MISSED` (**only** on unanswered 45s ring timeout — never on early caller cancel/end).
   - Deterministic keys: `CALL_STARTED:<callId>:<recipientUserId>` and `CALL_MISSED:<callId>:<recipientUserId>`.
   - Certificate status: `call-client.crt` / `call-client.key` (`CN=circleup-call`) already exists and is in allowlist.

---

## 7. Deferred Categories and Features

- **`EVENT` category:** Deferred until Event notification requirements are approved.
- **`AUTH` category:** Deferred until security alert requirements and suppression/preference behavior are defined.
- **`USER` and `MEDIA` categories:** Not added now.
- **`CALL_MISSED`:** Sent only when an invited `RINGING` participant reaches the 45-second unanswered ring timeout (`CALL_MISSED:<callId>:<recipientUserId>`). Early caller end/cancel transitions remaining invitations to `CANCELLED` and emits zero `CALL_MISSED` notifications.
- **`REPORT_SUBMITTED`:** Deferred until administrator recipient resolution is available.
- **No changes** to notification enums, preference models, database migrations, or Member Web UI in Phase 2.
- **`GroupService.ListGroupMemberIds`:** Authorized strictly to `circleup-call` over mTLS for group-wide calling fan-out (`CALL_STARTED:<callId>:<recipientUserId>` excluding caller).

---

## 8. Explicit Limitations of Best-Effort Synchronous Delivery

- **Delivery is NOT guaranteed.** If `notification-service` is down across both attempts (initial + 1 retry) or the producer JVM crashes after DB commit and before the gRPC call finishes, that notification is permanently lost.
- **No durable retry queue:** Failed notifications are logged and dropped — there is no background replay in Phase 2.
- **No cross-service atomic commit:** Domain DB writes and notification persistence occur in separate transactions/databases.
- **Mitigation path:** Long-term durability requires introducing a database-backed transactional outbox per producer (planned Phase 3+ improvement).

---

## 9. Open Product Decisions & Verification Items

1. **`GROUP_MEMBER_REMOVED` secondary admin notification:** Confirm during Phase 2A inspection whether remaining active admins can be resolved safely from existing `GroupService` state; otherwise defer secondary admin notification and notify only the removed user.
2. **`EXPENSE_*` / `SETTLEMENT_RECORDED` exact domain inspection (Phase 2C):** Confirm split participant & counterparty fields on `Expense` / `Settlement` entities and verify how event version/timestamp tokens are derived for `EXPENSE_UPDATED`.
3. **`CALL_STARTED` recipient source (Phase 2D):** Resolved via internal mTLS `GroupService.ListGroupMemberIds` (restricted strictly to `circleup-call`).
4. **`CALL_MISSED` definition (Phase 2D):** Timeout threshold is `45 seconds`; sent only to genuinely unanswered `RINGING` invitations that expire while the call is still `ACTIVE` (never on early caller cancel/end).
5. **`REPORT_SUBMITTED` admin resolution:** How active `ROLE_ADMIN` recipients should be discovered safely without cross-service DB access.
6. **`NOTIFICATION_GRPC_SERVER_ENABLED=true` persistence:** Confirm when to persist this flag in local/deployment `.env` (currently passed only at command runtime during Phase 1 live verification).
7. **Future categories (`EVENT`, `AUTH`):** Scope and preference rules for Phase 3+.

---

## 10. Phase 2A — `group-service` Integration Scope

When explicitly approved, Phase 2A will modify **only `services/group-service/`**:
1. Add `notification_service.proto` client stub generation reusing `group-server.crt` / `group-server.key` (`CN=circleup-group`).
2. Add a small internal `NotificationGrpcClient` enforcing:
   - TLS 1.3/1.2 mTLS to `circleup-notification:9092`
   - `1500 ms` deadline, max `2` attempts, `150–250 ms` jittered retry on retryable codes only
   - Safe fail-open logging (never fails/rolls back Group writes)
3. Trigger post-commit notifications for:
   - `InvitationService.createInvitation(...)` → `GROUP_INVITATION` (invitee; exclude inviter)
   - `InvitationService.acceptInvitation(...)` → `GROUP_MEMBER_ADDED` (added member only; exclude actor if self)
   - `GroupService.removeMember(...)` → `GROUP_MEMBER_REMOVED` (removed member; secondary admin notify only if safely resolvable)
   - `GroupService.updateMemberRole(...)` → `GROUP_ROLE_CHANGED` (affected member; exclude actor if self)
4. Add unit tests covering mapping, actor exclusion, deterministic `dedup_key` reuse, retryable vs non-retryable codes, and fail-open behavior.
5. Do **not** touch any other microservice, proto contract for Group, frontend, database schema, or Docker Compose.

---

## 11. Phase 3 Permanent Configuration Promotion & Cleanup Status (2026-12-27)

- **Completed:** Phase 3 permanent `docker-compose.yml` promotion and scratch override cleanup are complete; all 5 obsolete notification scratch overrides were deleted, and the stack runs independently using root `docker-compose.yml` + local `.env` (`NOTIFICATION_GRPC_SERVER_ENABLED=true`, `NOTIFICATION_GRPC_ENABLED=true`, `GROUP_SERVICE_TRANSPORT=grpc`).
- **Live-Verified State:**
  - Flyway `V1` and `V2` applied successfully on `notification_service`; runtime gRPC TLS server active on port `9092`.
  - Existing CA and certificates preserved; Auth and Event mTLS handshakes verified (`TLSv1.3`, `Verify return code: 0 (ok)`).
  - Phase 3 live-verified types: `AUTH_ROLE_CHANGED`, `AUTH_PASSWORD_CHANGED`, `EVENT_UPDATED`, `EVENT_CANCELLED`.
  - Prior Phase 2 live-verified types remain intact (`35` total records preserved across transition and cleanup).
  - `13/13` containers healthy; Gateway `/health` returned `HTTP 200`; no Git mutations performed during transition or cleanup.
- **Deferred / Operational Notes:**
  - `EVENT_CREATED` remains deferred pending approval for Event Service access to `GroupService.ListGroupMemberIds`.
  - `REPORT_SUBMITTED` remains deferred pending admin recipient resolution.
  - Occasional transient gRPC `DEADLINE_EXCEEDED` under Render PostgreSQL latency is handled by bounded retry and database deduplication (`uk_notifications_dedup_key`).
  - This records local Phase 3 integration verification only, not full production readiness or final CircleUp integration completion.
