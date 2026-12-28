# CircleUp — Monitoring, Observability & Alerting Guide

> **Current State (`2026-12-27`):** All 9 backend services expose Spring Boot Actuator `/actuator/health` internally (blocked externally with `404` at NGINX Gateway). NGINX emits structured JSON access logs with correlation IDs (`X-Request-Id`). **No Prometheus/Grafana stack is deployed yet.** `micrometer-registry-prometheus` is not yet added to service `pom.xml` files.

---

## 1. Existing Observability Assets

| Signal | Current Implementation | Exposure |
|---|---|---|
| **Service health** | Spring Boot Actuator `/actuator/health` on all 9 services + Docker healthchecks | Internal Docker network only (`404` at Gateway) |
| **Gateway health** | `GET /health` → `{"status":"UP","service":"circleup-gateway"}` | Public edge (`:8085` local) |
| **Access logs** | NGINX `circleup_json` JSON format (`time`, `correlationId`, `remoteAddr`, `method`, `uri`, `status`, `bytes`, `requestTime`, `upstreamAddr`, `upstreamStatus`) — excludes `Authorization` and payloads | `stdout` (container log driver) |
| **Application logs** | Spring Boot structured logs with correlation ID propagation | `stdout` |
| **Metrics export** | Spring Boot Actuator base installed; `micrometer-registry-prometheus` **not yet added** | N/A |
| **Alerting & dashboards** | Alert rule template added at [prometheus-alerts.yml](../../infrastructure/monitoring/prometheus-alerts.yml) | Pending Prometheus/Alertmanager deployment |

---

## 2. Minimal Production-Ready Metrics Path

To enable Prometheus scraping **without** adding heavy infrastructure prematurely:

1. Add `io.micrometer:micrometer-registry-prometheus` to each service's `pom.xml` during the next service build cycle.
2. Expose **only** `health,info,prometheus` internally (`MANAGEMENT_ENDPOINTS_WEB_EXPOSURE_INCLUDE=health,info,prometheus`).
3. Keep NGINX Gateway blocking `/actuator` with `404` so metrics are **never** publicly reachable.
4. Scrape internally over the private Docker/VPC network (or via mTLS sidecar) into managed Prometheus / Grafana Cloud / self-hosted Prometheus.

### Cardinality & Privacy Rules
- **NEVER** attach user IDs, email addresses, tokens, report IDs, group IDs, or call IDs as metric labels.
- Use bounded labels only: `service`, `method`, `uri` (route template), `status`, `outcome`, `error_type`.
- Never log raw `Authorization`, `Cookie`, passwords, OTPs, JWTs, or SMTP credentials.

---

## 3. Target Signals & Alert Thresholds

See [prometheus-alerts.yml](../../infrastructure/monitoring/prometheus-alerts.yml) for ready-to-load alert definitions covering:
- **Service availability:** Any service down for > 2 min (`critical`).
- **HTTP error rate:** 5xx rate > 2% for 5 min (`warning`), > 5% for 3 min (`critical`).
- **HTTP latency:** p95 > 2s for 5 min (`warning`) — aligns with invite/join SLA.
- **JVM & container resources:** Heap > 85% for 10 min; CPU throttling / container restarts.
- **PostgreSQL / HikariCP:** Pending connections > 0 for 2 min or pool saturation > 90%.
- **Valkey:** Connectivity failure or revocation-store error spikes (fail-closed auth impact).
- **Auth & Authz failures:** Spike in `401`/`403` rate (credential stuffing / misconfig signal).
- **Domain health signals (custom counters to instrument next):**
  - `auth.email_outbox` backlog age & dead-letter failures.
  - `event.reminders` scheduler failures / lag.
  - `notification.grpc` publish retry exhaustion.
  - `call.signaling` SSE disconnects / LiveKit token errors.
  - `media.upload` failures & quota rejections.
  - `rules.enforcement` resolution failures / fallbacks.

---

## 4. Operational Dashboard Panels (Minimum Viable Grafana Board)
1. **Golden Signals by Service:** RPS, p50/p95/p99 latency, 4xx/5xx error rate.
2. **Infrastructure:** Container CPU/RAM, restarts, JVM heap & GC pause time.
3. **Database & Cache:** HikariCP active/idle/pending connections, query latency, Valkey availability.
4. **Domain Flows:** Auth registrations & `email_outbox` queue, notification delivery outcomes, call active count & SSE errors, media upload success/size distribution.
