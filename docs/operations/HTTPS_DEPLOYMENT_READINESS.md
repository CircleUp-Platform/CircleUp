# CircleUp — HTTPS & Secure Deployment Readiness Audit

> **Status (`2026-12-27`):** **Local HTTP development environment only.** Public HTTPS deployment is **NOT YET LIVE**. Do not change local `http://localhost:*` settings in a way that breaks local development; apply TLS termination in the production edge/load balancer.

---

## 1. Current State Matrix

| Control | Current Implementation | Status | Risk / Gap | Production Requirement |
|---|---|---|---|---|
| **Edge TLS termination** | NGINX Gateway listens on plain `listen 8080;` (`default.conf.template`), mapped to `0.0.0.0:8085` locally | **Local HTTP only** | Traffic is unencrypted on non-local networks | Terminate TLS 1.2+/1.3 at cloud LB / reverse proxy (e.g., Caddy, Cloudflare, ALB, Render TLS) with automated cert renewal (ACME/Let's Encrypt) |
| **HSTS header** | Not emitted by Gateway | **Missing (prod)** | Downgrade / SSL-strip risk once HTTPS is live | Emit `Strict-Transport-Security: max-age=31536000; includeSubDomains` at TLS edge |
| **Security headers** | Gateway emits `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `X-Request-Id`, `server_tokens off` | **Good** | Missing `Content-Security-Policy` (CSP) | Add strict CSP header at frontend/edge hosting |
| **Frontend HTTPS URLs** | Local dev uses `http://localhost:5173` (Member Web) & `http://localhost:5174` (Admin Portal); `AUTH_GUARDIAN_CONSENT_CONFIRM_BASE_URL` is env-configurable | **Ready (env-driven)** | Production HTTPS URLs must be set per environment | Configure `https://app.<domain>` and `https://admin.<domain>`, plus HTTPS guardian confirmation URL |
| **Secure cookies** | Auth Service uses env/profile config (`application-prod.properties`) | **Verify in prod** | Cookies require `Secure; HttpOnly; SameSite=Lax/Strict` over HTTPS | Confirm `Secure` cookie flag is enabled in prod behind TLS edge |
| **CORS / Allowed origins** | Configured per service via environment/profile | **Verify in prod** | Wildcard or localhost origins must never remain in prod | Lock `CORS_ALLOWED_ORIGINS` strictly to production Member Web & Admin Portal HTTPS origins |
| **Trusted proxy / Forwarded headers** | Gateway overwrites `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto` and clears `Forwarded`, `X-Forwarded-Host`, `X-Forwarded-Port` on 8/9 services | **Minor gap** | **`/api/notifications`** passes `Host $http_host;` and does **not** clear `Forwarded` / `X-Forwarded-Host` / `X-Forwarded-Port` | Align `/api/notifications` block with all other routes |
| **Internal service exposure** | Only `circleup-gateway` (`0.0.0.0:8085`) is broadly bound; `livekit` (`7880-7882`) and `minio` (`9000-9001`) bind to `127.0.0.1`; all 9 backend services + `valkey` expose **no** host ports | **Good** | Ensure production firewall/SG blocks direct access to internal DB, Valkey, gRPC, and Actuator ports | Restrict public ingress to `:443` (and LiveKit TURN/UDP media ports only as required) |
| **Debug / Admin endpoints** | Gateway blocks `/actuator`, `/swagger-ui`, `/swagger-ui.html`, `/v3/api-docs` with `404` | **Good** | Keep `management.endpoints.web.exposure.include` minimal internally | Maintain Gateway blocklist and verify post-deploy with `curl` |
| **Media body size vs SLA** | Gateway `/api/media` sets `client_max_body_size 6m;` | **Mismatch** | Problem statement target requires **10 MB image upload** | Increase to `12m` (10 MB file + multipart overhead) when approved |
| **Secret externalization** | Secrets loaded via `.env` / environment vars; `.env` is gitignored; Gitleaks in CI | **Good (local)** | Local `.env` file must never be copied into prod images | Inject secrets via cloud secret manager with rotation schedule |
| **gRPC+mTLS internal certs** | Valid local CircleUp CA + per-service client certs (`auth`, `group`, `expense`, `report`, `call`, `event`, `notification`) | **Good (local)** | Self-signed dev CA unsuitable for public TLS; no auto-rotation | Use dedicated internal CA / service mesh / Vault PKI with rotation in production |

---

## 2. Production TLS Checklist Before Launch
1. Provision public domain + TLS certificates (automated renewal via ACME / managed cloud certs).
2. Configure reverse proxy / load balancer with HTTP → HTTPS `301` redirect and `Strict-Transport-Security`.
3. Update `AUTH_GUARDIAN_CONSENT_CONFIRM_BASE_URL`, `CORS_ALLOWED_ORIGINS`, and LiveKit WSS URL (`wss://...`) to production HTTPS/WSS origins.
4. Confirm `X-Forwarded-Proto: https` reaches Spring Boot services so generated URLs and `Secure` cookies behave properly.
5. Align `/api/notifications` header-clearing in `gateway/nginx/conf.d/default.conf.template`.
6. Align `/api/media` `client_max_body_size` with the 10 MB image requirement.
7. Verify externally that `/actuator/health`, `/swagger-ui`, and direct backend ports are unreachable.
