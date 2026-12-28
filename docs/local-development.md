# Local development

Run these commands from the repository root with Docker Engine, the Docker Compose plugin, Bash, Python 3, OpenSSL, and `flock` available. On CachyOS, the setup uses the existing Docker socket and does not install packages or start Docker.

```sh
./scripts/setup-local.sh
docker compose -f compose.local.yaml up -d
```

Setup validates Docker and both Compose modes, creates private local credentials and an mTLS CA, and prints the browser URLs. It does not start containers. First-time builds may download base images and Maven/npm dependencies. Both frontends build in Docker.

- Member Web at <http://localhost:5173>
- Admin Portal at <http://localhost:5174/console>
- Mailpit inbox at <http://localhost:8025>

The initial local admin is `admin@circleup.test`. Read its generated `AUTH_BOOTSTRAP_ADMIN_PASSWORD` privately from `.circleup/local/.env`. Auth creates this account only if it does not already exist. For normal member testing, register a separate account and open the verification link in Mailpit. Password reset emails also go to Mailpit.

## Profiles and container lifecycle

| Command | Effect |
|---|---|
| `docker compose -f compose.local.yaml up -d` | Start PostgreSQL, Valkey, Mailpit, Auth, User, Group, Notification, the gateway, and both frontends. |
| `docker compose -f compose.local.yaml --profile full up -d` | Also start Expense, Event, Media, Call, Report, Location, MinIO, and LiveKit. |
| `docker compose -f compose.local.yaml stop` | Stop the default services. |
| `docker compose -f compose.local.yaml restart` | Restart the default services using their existing environment. |
| `docker compose -f compose.local.yaml ps` | View container status. Use `-a` to also see completed initialization jobs. |
| `docker compose -f compose.local.yaml logs -f` | Follow logs. Pass one or more service names to narrow the output. |
| `docker compose -f compose.local.yaml down` | Remove the selected containers and networks, preserving named volumes. |

Use `--profile full` before the lifecycle subcommand when managing a full-stack run. Use `up -d` after applying configuration or rebuilding images. A restart alone reuses the existing container configuration. Add `--build` to the relevant `up` command after source changes.

Check available memory with `free -h`. For a cold build on an 8 GB machine, use `docker compose -f compose.local.yaml --parallel 1 build` before starting the lightweight profile. For full, use `docker compose -f compose.local.yaml --profile full --parallel 1 build` on a machine with enough memory. Full-stack startup includes ten JVMs and is best reserved for full integration testing.

## Isolation, data, and maintenance

Select `compose.local.yaml` explicitly for local development. An unqualified `docker compose` command uses the existing `docker-compose.yml` configuration, which can target an external database. Keep `COMPOSE_FILE` and `COMPOSE_PROJECT_NAME` unset in the shell and root `.env` for local commands. The local model has fixed PostgreSQL URLs through the `postgres` container, regardless of the root `.env` or `DB_HOST`. It uses project-scoped volumes and networks under `circleup-local`.

The local database is `circleup_local`. Postgres creates the four application roles and ten schemas at first initialization. The completed Flyway job runs each service's existing migrations as `circleup_migrator` before starting the application services. The runtime roles have schema usage and application data privileges for their assigned schemas, including new tables after migration, while Flyway history stays inaccessible to runtime roles. The migration jobs and Postgres are not published. JDBC uses SCRAM authentication on a private Docker network. Intra-container gRPC uses mTLS with separate client identities and a public CA certificate.

The generated `.circleup/local/.env` and per-service credential files are ignored and set to mode `600`. Keep a secure copy alongside any database backup. Setup reuses the existing values. If a credential file is missing while local data already exists, restore it instead of regenerating incompatible credentials. For expired local mTLS certificates, stop the stack, move `.circleup/local/certs` aside, rerun setup, and start again. Certificate renewal leaves database and application passwords in place.

PostgreSQL, Valkey, MinIO, and Mailpit have named volumes. A normal `down` keeps them. Removing volumes is a destructive local reset. The developer-facing frontend, Mailpit, MinIO API, and LiveKit ports are bound to loopback. Keep browser URLs on `localhost` so they match the login redirects and origin allowlists. In local Compose only, refresh cookies use HTTP on loopback with HttpOnly, SameSite, and origin checks. SMTP stays inside Docker and Mailpit is not configured for external relay.

## Full mode and smoke tests

- Upload and read an image through Member Web. Media Service uses a bucket-scoped MinIO user and signs URLs for the loopback MinIO endpoint.
- Open two Member Web sessions and confirm group authorization and updates over Location's WebSocket. The local build requests map tiles from the Member Web container. Place permitted XYZ PNG tiles for your development area at `.circleup/local/map-tiles/{z}/{x}/{y}.png` before testing the basemap. The map and location updates still open outside tile coverage, with no basemap there. No worldwide offline tile data is bundled.
- Join a Call Service room from two browser sessions on the same machine to test LiveKit signaling and media.
- The GitHub-hosted infrastructure job runs `tests/local/check-postgres.sh` for the local and staging role models. Each run applies migrations twice in a disposable database and verifies schema grants and Flyway history isolation. Hosted CI smoke-tests Valkey, Mailpit, MinIO, and LiveKit, and builds and scans both frontend images. Run the hosted checks for this project on machines with limited memory or slow disks.
