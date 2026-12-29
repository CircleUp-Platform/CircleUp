# CircleUp — Acceptance & Validation Plan

**Purpose:** Define exact verification steps and distinguish **existing automated tests**, **completed live checks**, and **future acceptance evidence** required before final release.  
**Excluded from Current Scope:** Mobile Member Application and Location Service (**Deferred**).

---

## 1. Evidence Layers Used in This Plan

| Layer | Meaning | Current Status |
|---|---|---|
| **Automated Tests** | Maven unit/integration + Vitest + ESLint + builds + `npm audit` | **Passing** (`771` backend pass, `215` frontend pass, `0` high npm vulns) |
| **Local Runtime / Live Verification** | 13-container Docker Compose, Gateway, mTLS handshakes, PostgreSQL read-only audits | **Passing** (`13/13` healthy, `20/20` proxy `401`, `35` live notification rows) |
| **Future Acceptance Evidence** | Authenticated browser suite, multi-user call load, 4G media timing, dynamic rules, cloud HTTPS | **Pending** |

---

## 2. Feature Acceptance Scenarios

### 2.1 Groups & Invitations (`GROUP-01`..`GROUP-06`, `PERF-01`)
- **Automated:** `group-service` 86/86 (concurrency, security, notification events).
- **Live verified:** Group creation, invitation creation (`GROUP_INVITATION`), acceptance, membership enforcement.
- **Still needed:** Invite by link/phone/email (once implemented), explicit ownership transfer UX, authenticated browser check of decline & leave flows, `< 2s` latency benchmark.

### 2.2 Images / Media (`MEDIA-01`..`MEDIA-06`, `PERF-06`)
- **Automated:** `media-service` 163/163 (schema, album, avatar, cleanup, 10 MB rule, MinIO client).
- **Still needed:** Live authenticated upload → album view → download → delete; thumbnail generation (if added); per-group storage quota enforcement (if added); 10 MB upload timing under simulated 4G (`< 5s`).

### 2.3 Expense Splitting (`EXP-01`..`EXP-06`, `PERF-05`)
- **Automated:** `expense-service` 101/101 (equal/fixed/percentage splits, debt simplification, settlements).
- **Live verified:** `EXPENSE_CREATED`, `EXPENSE_UPDATED`, `SETTLEMENT_RECORDED` notifications and cent-balanced math.
- **Still needed:** Authenticated browser regression covering all 3 split modes and multi-currency/rounding edge cases.

### 2.4 Group Calls (`CALL-01`..`CALL-06`, `PERF-03`, `PERF-04`, `LOAD-02`)
- **Automated:** `call-service` 40/40 + Member Web calls tests 15/15.
- **Live verified:** Full-screen WhatsApp-style Web calling, incoming ringing, Accept/Decline, caller-alone auto-end, 45s timeout (`CALL_STARTED`, `CALL_MISSED`).
- **Still needed:** Server-enforced participant & duration caps (once implemented), call connection timing (`< 5s`), and **≥ 8 participant stable audio** LiveKit test.

### 2.5 Events & Reminders (`EVT-01`..`EVT-05`, `NOTIF-01`, `NOTIF-02`)
- **Automated:** `event-service` 39/39.
- **Live verified:** Create, RSVP `GOING`, update (`EVENT_UPDATED`), soft-cancel (`EVENT_CANCELLED`) with actor exclusion & mTLS delivery.
- **Still needed:** Scheduled reminder jobs (once implemented), Event→Call link/trigger (once implemented), decision on deferred `EVENT_CREATED` notification.

### 2.6 Admin Portal & Configurable Rules (`ADMIN-01`, `ADMIN-02`, `REPORT-01`, `NOTIF-02`)
- **Automated:** `admin-portal` 52/52 (dashboard, users, groups, events, media, calls, reports, audit logs).
- **Live verified:** `PATCH /api/admin/users/{id}/role` → `AUTH_ROLE_CHANGED`, `POST /api/auth/change-password` → `AUTH_PASSWORD_CHANGED`, `REPORT_DECISION`.
- **Still needed:** Authenticated Admin Portal browser walkthrough; **dynamic Rules Catalog** (min/max group size, reg/join age, feature flags, quotas, call caps, region/org rules, immediate no-release effect) once scoped and implemented.

### 2.7 Security, Privacy & CI (`SEC-01`)
- **Verified locally:** Protobuf parity (5/5 group, 4/4 user, 8/8 notification), TLS pattern scan (`0` hits), zero tracked secrets, `npm audit --audit-level=high` (`0` vulnerabilities), `13/13` healthy.
- **Still needed:** Full GitHub Actions run on a clean PR branch (`trivy-scan`, `gitleaks-scan`, `semgrep-scan`, `docker-images`, `final-quality-gate`), threat model document, public HTTPS/TLS termination verification.

### 2.8 Performance & Load Targets (`PERF-01`..`PERF-06`, `LOAD-01`, `LOAD-02`)
- Not yet executed (strictly deferred from this documentation phase):
  - `k6` / `Gatling` suite for `5,000` concurrent users & group join/invite `< 2s`.
  - LiveKit load cluster for `500` simultaneous active calls & `≥ 8` participant stability.
  - Throttled 4G test for `10 MB` image `< 5s`.

---

## 3. Final Live Demo Script (In-Scope Web Platform)
1. **Member A** signs into Member Web, creates a group, invites **Member B**.
2. **Member B** accepts invitation, views group.
3. **Member A** shares a photo in a group album; **Member B** views and downloads it.
4. **Member A** records an expense split; **Member B** views simplified balance & settles.
5. **Member A** creates an event; **Member B** RSVPs `GOING`; **Member A** updates event and verifies notification.
6. **Member A** starts a group call; **Member B** receives ringing overlay, accepts, talks/mutes, and ends.
7. **Admin** opens Admin Portal, reviews dashboard, user list, audit logs, reports, and read-only oversight (plus dynamic rule change once implemented).

*(Location sharing and Mobile client steps are explicitly deferred from the current-scope demo.)*
