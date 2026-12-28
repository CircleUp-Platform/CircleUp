# CircleUp staging deployment

Deploy only after the Media Service GHCR pilot succeeds and CI has published a complete release for one approved `develop` revision. Use a Linux VM with Docker Engine, the Compose v2 plugin, Python 3, and SSD storage. Start with 4 vCPU, 8 GB RAM and at least 80 GB SSD for a small staged test. Check cumulative memory, database growth, and call bandwidth under load before increasing traffic.

## Network and TLS

- Point the web, media, and LiveKit DNS names to the VM. Caddy terminates public HTTPS. Permit TCP 80/443, TCP 7881 and UDP 7882; restrict SSH to approved addresses or private administrative access. The media ports are for LiveKit ICE fallback and UDP media.
- Keep the Admin Portal under `/admin/` on the same HTTPS origin as Member Web so the host-only refresh cookie remains scoped to that host. Restrict `/admin/` and `/api/admin/` to the actual administrator network CIDR. Application role checks remain active.
- Keep host access to PostgreSQL, Valkey, MinIO administration, internal services, Actuator, and gRPC closed. Check that Docker's published ports match the cloud firewall. When adding a reverse proxy or load balancer, review the Caddy client IP trust settings first.
- Verify the deployment network range `172.29.245.0/28` does not conflict with the VM's networks. The gateway trusts HTTPS forwarding from the Caddy address on this network.
- Keep an offline or otherwise separately protected staging CA private key. Provision only the signed leaf certificates, leaf keys and CA public certificates on the VM. Use a PostgreSQL server certificate with the DNS SAN `postgres`, and service identities matching `infrastructure/certs/generate-dev-certs.sh` with appropriate SAN and EKU. The development certificate generator is a reference for identities. Use separate staging issuance, with no development keys.

## Staging files and runtime secrets

Use a dedicated directory outside the checkout such as `/etc/circleup/staging`. Restrict directory traversal to operators and grant mounted files only the access the container identity needs. Use mode 600 for host environment files, and provide the PostgreSQL server key in `postgres-tls/server.key` with the ownership and restricted mode accepted by the PostgreSQL image. Mount the corresponding `postgres-tls/server.crt`, trust root `postgres-ca.crt`, and application mTLS files in `certs/`. Use PKCS#8 keys for the Java gRPC services. Back up private material securely and keep the CA signing key off the application host.

| File | Contents |
|---|---|
| `settings.env` | `STAGING_STATE_DIR`, `STAGING_WEB_HOST`, `STAGING_MEDIA_HOST`, `STAGING_LIVEKIT_HOST`, `STAGING_PUBLIC_IP`, `STAGING_ADMIN_CIDR`. Leave `STAGING_BOOTSTRAP_ADMIN_ENABLED` false after first enrollment. |
| `postgres.env`, `flyway.env` | PostgreSQL bootstrap and migration passwords. In `postgres.env`, set `POSTGRES_PASSWORD`, `FLYWAY_PASSWORD`, and a unique `DB_<SERVICE>_PASSWORD` for each backend. In `flyway.env`, set the matching `FLYWAY_PASSWORD` only. |
| `db-<service>.env` | `SPRING_DATASOURCE_USERNAME=cu_<service>` and the matching `SPRING_DATASOURCE_PASSWORD` for that service. Use service names without the `-service` suffix. |
| `jwt.env`, `rules.env`, `auth.env` | Set `CIRCLEUP_JWT_SECRET`; `CIRCLEUP_INTERNAL_RULES_SERVICE_TOKEN`; and a separate `AUTH_EMAIL_OUTBOX_ENCRYPTION_KEY` plus `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, and `MAIL_FROM` for TLS SMTP in the respective files. If bootstrapping an admin, provide `AUTH_BOOTSTRAP_ADMIN_EMAIL` and `AUTH_BOOTSTRAP_ADMIN_PASSWORD` temporarily. Generate the signing key, rules token, and outbox key independently with a CSPRNG, using at least 32 random bytes for each. |
| `valkey.env`, `event-cache.env` | Non-default `VALKEY_USERNAME`, `VALKEY_PASSWORD`; use the matching `REDIS_USERNAME`, `REDIS_PASSWORD` for Event Service. |
| `minio-root.env`, `minio-app.env` | `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`; separate `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY` for Media Service's bucket-scoped account. |
| `livekit.env`, `call.env` | `LIVEKIT_KEYS` in the form `id: secret`; matching `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` for Call Service. |

Postgres bootstraps roles and schemas only on the first start of a new data volume. The Flyway job runs before application containers and owns the schemas and migration history. Each backend receives only its own database login. Make password rotations through an authorized database change and coordinate the corresponding service restart. Changing an environment file alone does not rotate a password stored by PostgreSQL.

## Release verification and deployment

After separate approval, choose a successful protected `develop` push run at the current branch tip and check its full SHA, run ID, completed attempt number, and final quality gate. Set the repository variable `CIRCLEUP_GHCR_PILOT_APPROVAL` to `SHA:RUN_ID:NEXT_ATTEMPT`, where the next attempt is the completed attempt plus one. Rerun all jobs for that run. The caller and publisher both require an exact match, and the final gate must pass again on that attempt. Other revisions, run IDs, attempts, and PR events cannot match. Delete the approval variable after the attempt and leave the legacy `CIRCLEUP_GHCR_PUBLISH` flag false.

Record the package owner, revision tag, immutable digest, and Trivy report. Require the separate hosted verifier to pull the digest with only `packages: read` and match the scanned image ID and source and revision labels. If package access fails, review the package's existing Actions grants before retrying.

Then review a separate all-images publisher. It should publish the same archived images that passed Trivy, use unique revision/run/attempt tags and job-scoped `packages: write`, and produce one manifest only after all thirteen GHCR digests resolve. Approve the non-secret `CIRCLEUP_STAGING_WEB_HOST` repository variable before the release build. The publish workflow must record that hostname and `/admin/` in its frontend manifest metadata.

Obtain the complete manifest from the trusted protected-branch run. It contains `repository`, `ref`, `revision`, `workflow_run_id`, `workflow_run_attempt`, `frontend`, and `images`. Check the run's push event, full SHA, attempt and success with `gh run view RUN_ID --attempt ATTEMPT --repo CircleUp-Platform/CircleUp --json headSha,headBranch,event,attempt,conclusion,jobs`. Verify the exact `CircleUp CI - Final Quality Gate` conclusion and all registry digests. Check out the matching approved commit on the VM for Compose, migration SQL and configuration. For private packages, authenticate to GHCR with restricted read access and a protected Docker credential store. Review and record the selected infrastructure image digests before deployment.

On the VM, from that checkout, with the appropriate values exported to the shell:

```sh
umask 077
state=/etc/circleup/staging
candidate=$(mktemp "$state/release.XXXXXX")
python3 scripts/verify-release.py release.json --revision "$APPROVED_SHA" \
  --web-host "$STAGING_WEB_HOST" --admin-cidr "$STAGING_ADMIN_CIDR" > "$candidate" &&
  mv -- "$candidate" "$state/release.env"
docker compose --env-file "$state/settings.env" --env-file "$state/release.env" -f compose.deploy.yaml config --quiet
docker compose --env-file "$state/settings.env" --env-file "$state/release.env" -f compose.deploy.yaml pull
docker compose --env-file "$state/settings.env" --env-file "$state/release.env" -f compose.deploy.yaml up -d --no-build --wait
```

Proceed to each command only after the previous command succeeds. The validator rejects missing or unexpected images, mutable tags, revision mismatches, and incompatible frontend settings. Matching those fields does not establish provenance. The protected workflow and matching registry records establish which images were approved.

Verify health and HTTPS, signup/email, login and refresh, restricted Admin access inside/outside the approved CIDR, group invitations and notification delivery, location WebSockets, media upload/download, and a browser-to-browser call. Confirm that internal ports and gateway routes are inaccessible from the public network. Watch container restarts, memory and disk use.

Before upgrading, keep the previous manifest and a tested encrypted off-host backup of PostgreSQL, MinIO data and relevant Valkey state. Follow the checked-in backup runbook and rehearse a restore on an isolated instance. If application rollout fails, return to the previous approved checkout and manifest. Roll back the previous image set directly only when the database migration is backward-compatible. For incompatible schema changes, follow the reviewed restore or forward-repair plan before putting an earlier image set back in service.
