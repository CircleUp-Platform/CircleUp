# CircleUp — Security Threat Model (STRIDE)

> **Scope & Honesty Statement:** This threat model covers the 9 in-scope backend microservices (`auth`, `user`, `group`, `expense`, `event`, `media`, `call`, `report`, `notification`), NGINX API Gateway, Valkey, MinIO, LiveKit, Member Web, and Admin Portal as of `2026-12-27`. **Mobile App** and **Location Service** are deferred and out of scope. No third-party penetration test or formal security certification (e.g., SOC 2 / ISO 27001) has been performed.

---

## 1. Architecture & Trust Boundaries

| Boundary ID | Description | Protocol / Control |
|---|---|---|
| **TB-1** | Public browser clients (`member-web`, `admin-portal`) → NGINX API Gateway (`:8085` local / TLS edge in prod) | HTTP local / HTTPS required in prod; CORS, edge rate limits, security headers |
| **TB-2** | NGINX API Gateway → Internal microservices (Docker network) | Internal HTTP; Gateway strips/normalizes forwarding headers (note `/api/notifications` gap below) |
| **TB-3** | Microservice → Microservice internal RPC (`group`, `user`, `notification`) | gRPC + mutual TLS (mTLS) with CircleUp CA and client-identity allowlists |
| **TB-4** | Microservice → Auth Service dynamic rules endpoint | Shared internal token (`INTERNAL_RULES_SERVICE_TOKEN`) |
| **TB-5** | Microservice → PostgreSQL (Render managed, TLS `sslmode=require`) | Schema-per-service logical isolation; shared runtime account residual risk |
| **TB-6** | Microservice → Valkey (token revocation / rate limits) | Internal network only (`6379/tcp` unexposed) |
| **TB-7** | Media Service / Client → MinIO object storage | Presigned URLs; `127.0.0.1:9000-9001` local binding |
| **TB-8** | Call Service / Client → LiveKit SFU | Signed LiveKit room tokens issued only after membership/participant authz |
| **TB-9** | Auth Service → External Gmail SMTP | Transactional `auth.email_outbox` + async worker; TLS SMTP |

---

## 2. STRIDE Threat Register

| # | Area | STRIDE | Asset | Trust Boundary | Threat Scenario | Likelihood | Impact | Risk | Existing Mitigation | Residual Risk | Recommended Action |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Authentication & account lifecycle | S / T | User accounts, passwords, sessions | TB-1, TB-9 | Credential stuffing, account enumeration, or weak password reset/registration abuse | Medium | High | **High** | BCrypt hashing, Valkey rate limits, Gateway `auth_edge` (`30r/m`), async email outbox for guardian verification | Distributed credential stuffing from many IPs | Add MFA/passkey support & anomaly detection before public launch |
| 2 | JWT issuance, validation, expiration, revocation | S / E | Access/refresh tokens | TB-1, TB-2, TB-6 | Forged, expired, or revoked JWT accepted by a downstream service | Low | Critical | **Medium** | Shared signing secret validation, `token_version` checked fail-closed against Valkey in all services, short TTL | Shared symmetric HS256 secret blast radius across all services | Migrate to asymmetric RS256/ES256 JWKS with key rotation |
| 3 | Role & group membership authz | E / I | Group data, expenses, events, media, calls | TB-2, TB-3 | Non-member reads or mutates another group's resources | Low | High | **Medium** | Every service verifies JWT + active group membership (gRPC/HTTP) before mutation or token issuance | Transient lookup outages fail closed (availability risk) | Maintain automated cross-group negative tests in CI |
| 4 | Admin privilege escalation | E | Admin Portal APIs, roles, rules, consents | TB-1, TB-2 | `ROLE_USER` accesses `/api/admin/**` or escalates own role | Low | Critical | **Medium** | Role checks enforced server-side in Auth/Report/Admin APIs; `token_version` bumped on role change; `AUTH_ROLE_CHANGED` alert | Compromised single admin credential has broad power | Require admin MFA, step-up auth, and dual-approval for high-risk rule changes |
| 5 | Internal service auth & gRPC+mTLS | S / T / I | Inter-service RPCs | TB-3 | Rogue container or MITM spoofs `GroupService` or `NotificationService` | Low | High | **Medium** | Mutual TLS with CircleUp CA, strict client CN allowlists (`circleup-group`, `circleup-report`, `circleup-expense`, `circleup-call`, `circleup-event`, `circleup-auth`), CI scan blocks `InsecureTrustManager` | Local dev CA key stored on disk; no automated cert rotation | Use short-lived mTLS certs from Vault/cert-manager in production |
| 6 | Dynamic Admin Rules tampering / bypass | T / E | Platform rules (`auth.platform_rules`) | TB-2, TB-4 | Unauthorized rule edit or cache staleness bypasses age/group/call/media limits | Low | High | **Medium** | Admin-only write APIs, `INTERNAL_RULES_SERVICE_TOKEN` for service reads, immediate cache refresh/enforcement in Auth, Group, Media, Call | Shared static internal token across 4 services | Rotate `INTERNAL_RULES_SERVICE_TOKEN` on schedule; add audit alerts on rule edits |
| 7 | Event & call authorization | S / E | Events, RSVPs, LiveKit call rooms | TB-2, TB-8 | Uninvited or declined user joins active call or spoofs SSE signaling | Low | High | **Medium** | PostgreSQL conditional participant transitions, `joinCall` validates active call + invited/LEFT status **before** LiveKit token issuance, caller excluded from incoming ring | SSE connection lives up to 3600s; token revocation relies on reconnect/periodic check | Re-validate token version periodically on long-lived SSE streams |
| 8 | Media access, quotas & malicious uploads | T / D / I | MinIO objects, group albums | TB-1, TB-7 | Oversized file upload, malware/SVG XSS, or cross-group object access | Medium | Medium | **Medium** | Content-type allowlist, server-side size limit (`MEDIA_IMAGE_MAX_SIZE_BYTES=10485760`), presigned URLs scoped after group membership check | **Gap:** Gateway `/api/media` caps at `6m` (under 10 MB requirement); no virus scanning or per-group quota yet | Align Gateway limit with policy (`10m+`), add ClamAV/async malware scan & per-group quotas |
| 9 | Report privacy & moderation abuse | I / T | Reports, reporter identity | TB-2, TB-3 | Reporter identity or private description leaked in notifications or non-admin reads | Low | High | **Low** | `REPORT_SUBMITTED` uses minimal PII-free text (`"A new <targetType> report is awaiting moderation review."`); moderator recipients default to empty; admin-only queue APIs | Malicious mass-reporting spam could noise moderators | Rate-limit per-user report submissions (already `report_mut_edge` + service limit) & alert on spikes |
| 10 | Guardian consent & child data (under-18) | I / E / R | DOB, guardian email, consent records | TB-1, TB-5, TB-9 | Minor bypasses age gate, spoofed guardian confirms consent, or DOB exposed in logs/JWT | Medium | Critical | **High** | Minor accounts disabled until `VERIFIED`, hashed confirmation tokens, legal verification separate from email click, DOB excluded from JWTs & logs | External identity/KYC legal verification provider not yet connected | Complete legal counsel review & KYC integration before onboarding real minors |
| 11 | Notification recipient abuse & info disclosure | I / S | In-app notifications | TB-3 | Cross-user notification delivery or duplicate/spam notifications | Low | Medium | **Low** | DB unique deduplication keys, actor exclusion on group/event/expense/call events, minimal safe copy, mTLS producer allowlist | Unconfigured `moderation-recipient-ids` sends zero report alerts (fail-safe) | Add alert if notification outbox/retry failure rate exceeds threshold |
| 12 | Injection, XSS, CSRF, SSRF, IDOR | T / I / E | All web & API endpoints | TB-1, TB-2 | SQLi via inputs, stored XSS in group/event text, CSRF on cookie flows, SSRF via URLs, IDOR via UUIDs | Low | High | **Medium** | Parameterized JPA/Hibernate queries, React auto-escaping, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, UUID keys + ownership checks | No explicit `Content-Security-Policy` header on Gateway; no formal DAST run | Add strict CSP header at edge and run ZAP/DAST against staging |
| 13 | Rate limiting, brute force, replay & DoS | D | Gateway, Auth, Report, LiveKit | TB-1 | Traffic flood exhausts CPU, DB connections, or SMTP quota | Medium | High | **Medium** | NGINX `limit_req` on `/api/auth/`, `/api/admin/`, mutating `/api/groups`, `/api/invitations`, `/api/reports`; timeouts & `client_max_body_size 1m` default | Read endpoints and `/api/events`, `/api/expenses`, `/api/calls` lack edge rate limits; no WAF/CDN | Add edge WAF/CDN + read-endpoint rate limits in production |
| 14 | Secrets management & deployment config | I / E | `.env`, JWT secret, SMTP creds, DB URL | TB-5, TB-9 | Secret committed to Git, leaked in logs, or reused across envs | Low | Critical | **Medium** | Gitleaks CI scan, `.env` gitignored, non-root Docker runtime, no secrets in responses/logs | Local `.env` holds static secrets; no KMS/Vault rotation in repo | Use cloud Secrets Manager / Vault with automated rotation in production |
| 15 | Database compromise & recovery | T / I / D | Shared Render PostgreSQL | TB-5 | Single compromised service reads/modifies another service's schema, or accidental data loss | Medium | Critical | **High** | Schema-per-service logical separation; `postgresql-least-privilege-plan.sql` drafted; TLS `sslmode=require` | **Gap:** Least-privilege DB roles not yet enforced in runtime; no verified isolated restore drill | Apply least-privilege PostgreSQL roles per service & run scheduled isolated restore drills |
| 16 | Dependency & supply-chain risks | T / E | Maven/npm deps & Docker images | CI/CD | Vulnerable transitive package or compromised base image | Low | High | **Low** | CI runs `npm audit --audit-level=high`, Trivy SBOM scan (`HIGH,CRITICAL`), Semgrep SAST, Gitleaks, non-root container check, pinned SHA digests for scanners | Full GitHub Actions PR run pending on current branch | Enable branch protection requiring `final-quality-gate` on `main`/`develop` |

---

## 3. Additional Gateway Finding Discovered During Phase 6 Audit

- **`gateway/nginx/conf.d/default.conf.template` (`location ^~ /api/notifications`):** Unlike all other upstream location blocks, `/api/notifications` uses `proxy_set_header Host $http_host;` and omits clearing `Forwarded`, `X-Forwarded-Host`, and `X-Forwarded-Port`. Risk: **Low** (header spoofing mitigation inconsistency). **Recommended action:** Align `/api/notifications` with the other location blocks during the next Gateway maintenance window.
- **No HSTS / TLS termination inside Gateway:** Expected for local Docker development (`:8080`). Production **must** terminate TLS 1.2+/1.3 at the edge load balancer/reverse proxy and emit `Strict-Transport-Security`.

---

## 4. Top Priority Residual Risks Before Public Production
1. **Guardian consent legal verification (High):** External KYC/legal verification provider + formal privacy/COPPA/DPDP review required before onboarding real minors.
2. **PostgreSQL least-privilege isolation & restore drill (High):** Enforce per-service DB roles (`docs/security/postgresql-least-privilege-plan.sql`) and execute an isolated restore drill.
3. **Production HTTPS, WAF & HSTS (High):** Currently HTTP-only locally.
4. **Full-scale load & capacity validation (Medium/High):** `5,000` concurrent users and `500` active calls not yet executed in a dedicated staging cluster.
