# CircleUp — PostgreSQL Backup & Restore Runbook

> **Status:** Runbook documented (`2026-12-27`). **Live isolated restore drill: PENDING** (no approved isolated target PostgreSQL instance is provisioned in this local environment). Never run destructive restore commands against the shared Render PostgreSQL database.

---

## 1. Database & Schema Inventory

All 9 in-scope CircleUp backend services share a single managed Render PostgreSQL 17 instance with **schema-per-service** isolation:

| Service | PostgreSQL Schema | Flyway Migrations | Latest Applied Version |
|---|---|---|---|
| `auth-service` | `auth` (or configured schema) | `V1`–`V12` | `V12` (`email_outbox` guardian consent type) |
| `user-service` | `user_service` | `V1`–`V2` | `V2` (nullable `date_of_birth`) |
| `group-service` | `group_service` | Managed via Flyway | Current |
| `expense-service` | `expense_service` | Managed via Flyway | Current |
| `event-service` | `event_service` | `V1`–`V2` | `V2` (`event_reminders`) |
| `media-service` | `media_service` | Managed via Flyway | Current |
| `call-service` | `call_service` | `V1`–`V3` | `V3` (`event_id` on `call_sessions`) |
| `report-service` | `report_service` | Managed via Flyway | Current |
| `notification-service` | `notification_service` | `V1`–`V2` | `V2` (Event & Auth notification types) |

*(Note: Verify exact schema names in `DATABASE_URL` / `currentSchema` before executing targeted dumps. MinIO media object binaries are stored separately and require independent bucket replication/backup.)*

---

## 2. Backup Strategy & Retention

| Tier | Mechanism | Frequency | Retention | Storage & Encryption |
|---|---|---|---|---|
| **Managed PITR / Snapshots** | Render PostgreSQL automated backups | Continuous WAL + daily snapshot | Per Render plan (minimum 7–30 days recommended for prod) | Provider-managed AES-256 at rest; TLS in transit |
| **Logical Schema Backups** | `pg_dump --format=custom --no-owner --no-acl` | Daily (pre-migration mandatory) | 30 daily, 12 monthly | Encrypted object storage (AES-256 / SSE-KMS); restricted IAM role |
| **MinIO Object Storage** | Bucket sync / versioning (`mc mirror`) | Daily incremental | 30 days | Encrypted bucket; keep aligned with `media_service` metadata |

**Credential Protection:**
- Never pass passwords on the CLI (`-W` or `PGPASSWORD` via secret manager only).
- Never store dumps inside the Git repository or unencrypted local folders.
- Verify `.gitignore` excludes `*.dump`, `*.sql.gz`, and backup artifacts.

---

## 3. Recovery Objectives (Proposed Production Targets)

| Metric | Target | Notes |
|---|---|---|
| **RPO (Recovery Point Objective)** | **≤ 15 minutes** (PITR) / **≤ 24 hours** (daily logical dump) | Requires Render PITR enabled for production tier |
| **RTO (Recovery Time Objective)** | **≤ 60 minutes** | Includes provisioning DB, restore, Flyway check, service restarts, and smoke test |

---

## 4. Creating a Logical Backup (Example — Safe Read-Only)

Run from a host with `pg_dump` 17 installed and `DATABASE_URL` injected from a secret manager:

```powershell
# Do NOT commit output files or echo DATABASE_URL.
$ts = Get-Date -Format "yyyyMMdd-HHmmss"
pg_dump --format=custom --no-owner --no-acl --blobs --verbose `
  --file="circleup-backup-$ts.dump" `
  "$env:DATABASE_URL"
```

---

## 5. Backup Integrity Verification

Before relying on any dump file:

```powershell
# Verify archive table of contents (non-destructive)
pg_restore --list "circleup-backup-$ts.dump" | Select-Object -First 30

# Record SHA-256 checksum alongside backup metadata
Get-FileHash "circleup-backup-$ts.dump" -Algorithm SHA256
```

Confirm the TOC lists tables and `flyway_schema_history` entries for all 9 service schemas.

---

## 6. Restore Prerequisites (Isolated Target ONLY)

1. Provision a **brand-new, isolated** PostgreSQL 17 instance (never the live production/shared database).
2. Confirm `RESTORE_DATABASE_URL` points to the isolated host (double-check hostname before running!).
3. Ensure least-privilege roles exist if restoring with role ownership (`docs/security/postgresql-least-privilege-plan.sql`).
4. Ensure sufficient disk space (≥ 2× uncompressed dump size).

---

## 7. Controlled Restore Steps (Isolated Target ONLY)

```powershell
pg_restore --format=custom --no-owner --no-acl --clean --if-exists `
  --dbname="$env:RESTORE_DATABASE_URL" `
  "circleup-backup-$ts.dump"
```

---

## 8. Post-Restore Verification Checklist

1. **Schema & row-count comparison** (read-only query against both source and restored DB):
   ```sql
   SELECT table_schema, table_name,
          (xpath('/row/cnt/text()', query_to_xml(format('SELECT count(*) AS cnt FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text::int AS row_count
   FROM information_schema.tables
   WHERE table_type = 'BASE TABLE'
     AND table_schema NOT IN ('pg_catalog', 'information_schema')
   ORDER BY table_schema, table_name;
   ```
2. **Flyway migration state:** Confirm `SELECT version, description, success FROM <schema>.flyway_schema_history ORDER BY installed_rank DESC LIMIT 3;` shows `success = true` for every service schema.
3. **Service connectivity smoke test:** Point one isolated staging instance of Auth, Group, Event, Call, Report, Notification, Expense, Media, and User to the restored DB; verify `/actuator/health` returns `UP` and Gateway routes return `401` (unauthenticated) / `200` (synthetic authenticated read).
4. **Data integrity checks:** Confirm zero orphan `call_participants`, balanced expense totals, and expected notification deduplication constraints.

---

## 9. Rollback & Recovery Limitations

- **Schema-only restore without MinIO sync** can leave `media_service` database records referencing missing or orphaned object keys.
- **PITR limitation:** Requires provider support; free/low-tier hosted databases may only retain short-lived snapshots.
- **Local drill blocker (`2026-12-27`):** `pg_dump` 17 and `psql` 17 are installed locally, **but no isolated target PostgreSQL instance is provisioned**, and restoring over the live shared Render database is strictly prohibited.
- **Recommended next step:** Provision a temporary isolated PostgreSQL 17 container or staging DB, execute Steps 4–8, record checksums/row-count parity/elapsed RTO, and archive evidence.
