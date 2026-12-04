<div align="center">

<h1>Gnester Lite</h1>

A NestJS reference API for sessions, data permissions and audit logging.

[中文](README.md) · [English](README.en.md)

![CI](https://github.com/guoxk-me/gnester-lite/actions/workflows/ci.yml/badge.svg) ![MIT](https://img.shields.io/badge/license-MIT-2563eb) ![Node 24](https://img.shields.io/badge/Node-24-417e38) ![TypeScript](https://img.shields.io/badge/TypeScript-3178c6) ![NestJS-12](https://img.shields.io/badge/NestJS-12-475569) ![PostgreSQL-18](https://img.shields.io/badge/PostgreSQL-18-475569) ![Live_demo-MSW](https://img.shields.io/badge/Live_demo-MSW-475569)

[Live demo](https://gvueter-lite-mock.vercel.app) · [Use template](https://github.com/guoxk-me/gnester-lite/generate) · [Gvueter Lite](https://github.com/guoxk-me/gvueter-lite) · [OpenAPI](openapi.json) · [Deployment](docs/deployment.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

</div>

Gnester Lite is the NestJS backend for Gvueter Lite. It uses native ESM, Express, TypeORM, PostgreSQL 18 and strict TypeScript. The API provides cookie sessions, same-origin CSRF checks, role permissions, data scope and audit logs. The public frontend demo runs with mock data. Sign in with `admin` / `123456`. [Frontend](https://github.com/guoxk-me/gvueter-lite) · [Live mock demo](https://gvueter-lite-mock.vercel.app/)

```mermaid
flowchart LR
    Browser --> Edge[Caddy or Nginx over HTTPS]
    Edge --> Web[Vue static assets]
    Edge --> API[Same-origin NestJS API]
    API --> DB[(PostgreSQL)]
    API --> Files[Local volume or S3]
```

## Local quick start

Use Node 24.22.0 or later in the 24.x line, pnpm 12.25.1 and Docker. From a new backend checkout:

```sh
pnpm install --frozen-lockfile
test -f .env || cp .env.example .env
pnpm db:up
pnpm migration:run
pnpm admin:init
pnpm start:dev
```

The initializer prints a one-time administrator password. Change it at first login. Use `pnpm admin:recover` if recovery is needed. The default API address is `127.0.0.1:3000` and the development PostgreSQL port is 15432. In a sibling `gvueter-lite` checkout, install dependencies and run `VITE_API_MODE=real pnpm dev`. If you start the API with `PORT=3100 pnpm start:dev`, set `VITE_API_TARGET=http://127.0.0.1:3100` on the frontend. For mock-only development run `pnpm dev` in the frontend. [Frontend quick start](https://github.com/guoxk-me/gvueter-lite/blob/main/README.en.md)

## API capabilities

| Area                              | Endpoints and behavior                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sessions and profile              | `/api/auth/session`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/change-password`, `/api/auth/profile` and `/api/auth/sessions` support session recovery, login, password changes, profile edits and device revocation. Writes use the current cookie and auth context.                                                                                                                                                               |
| Screen lock and login security    | `POST /api/auth/verify-password` verifies the current user. Login and verification share rate limits and the 15-minute account failure window. Hitting the threshold revokes the current session and returns `429 LOGIN_RETRY_LATER`. Audit readers may inspect `/api/security/login-overview` and `/api/security/failed-logins`. A super administrator can unlock accounts at `POST /api/security/login-locks/:id/unlock`.                 |
| Administration                    | Super administrators manage users, roles, permission grants and global sessions through `/api/users`, `/api/roles` and `/api/sessions`. Departments support member management. Data scopes include all, department and descendants, department, self and selected departments. Files, announcements, departments and audit access apply scope alongside feature permissions.                                                                |
| Monitoring and dashboard          | `GET /api/system/monitor` returns process, CPU, memory, database and storage metrics. Snapshots are shared for three seconds. Audit counts use a PostgreSQL estimate at 10,000 estimated rows. Polling preserves idle expiry. `GET /api/dashboard/overview?days=7` also accepts 30. Global statistics require audit read permission and all-data scope.                                                                                     |
| Scheduled jobs                    | Super administrators can list (`GET /api/jobs`), configure (`PATCH /api/jobs/:id`), trigger (`POST /api/jobs/:id/run`) and inspect history (`GET /api/jobs/:id/runs`). The frontend page is `/system/jobs`. Jobs clean expired sessions, completed write receipts, audit logs and job execution history. Audit cleanup is disabled initially. A PostgreSQL session advisory lock prevents concurrent runs of the same job across instances. |
| Audit and import                  | `GET /api/audit-logs` and `/api/audit-logs/export` apply the same filters and scope. CSV exports cap at 5,000 rows and return `X-Export-Truncated: true` if more match. User imports require super admin. Dictionary imports require `manage:Dict`. Both accept 1–500 rows and report per-row failures.                                                                                                                                     |
| Settings, notifications and files | Public settings expose branding and upload policy. `manage:Setting` permits reading and writing `/api/settings`. `?include=watermark` includes optional watermark configuration. Announcements can target users or roles. Files support local and S3-compatible storage.                                                                                                                                                                    |

Development and test expose Swagger at `/docs` and `/docs-json`. The offline snapshot includes parameters, schemas and media types for file download, CSV and SSE. Run `pnpm run openapi:export` after contract changes, then `pnpm run openapi:check`. Both work without a database connection. [OpenAPI snapshot](openapi.json)

## Configuration and directories

Configuration precedence is process environment, development `.env`, then `config/default.yaml`. Production uses injected environment variables. Tests pass explicit inputs. Unknown YAML fields, duplicate keys, empty overrides and invalid values fail at startup. Business services read the validated snapshot through Nest's typed `ConfigService`.

| Setting                                                                                                     | Purpose                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `NODE_ENV`, `HOST`, `PORT`                                                                                  | Runtime mode and HTTP listener. Ports must be 1–65535.                                                                         |
| `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USERNAME`, `DATABASE_PASSWORD`, `DATABASE_SSL` | PostgreSQL connection. Supply the password through environment configuration. SSL accepts `true` or `false`.                   |
| `SCHEDULER_ENABLED`, `SCHEDULER_POLL_INTERVAL_MS`                                                           | Enable automatic maintenance and set the polling interval. The default interval is 30,000 ms, within a 5,000–300,000 ms range. |
| `LOG_LEVEL`, `LOG_FORMAT`                                                                                   | Development defaults to debug/pretty. Production and tests default to info/json. Pretty logging uses a development dependency. |

`src/main.ts` loads configuration and manages startup and shutdown. `src/config/` validates settings. `src/database/` registers entities and owns the migration entry point. `src/modules/identity/` orchestrates permissions, scopes and transactions across leaf modules. Each leaf owns its entity and repository and exposes its module, service and types. The jobs leaf owns schedules and run history. Migration `1764850000000-CreateScheduledJobsTables.ts` creates both tables and seeds four jobs. `src/common/` contains neutral contracts and shared maintenance logic. Commands live under `src/commands/`.

Keep dependencies directed from identity to leaf modules. Leaf modules access their own persistence, and cross-module transactions pass the same `EntityManager`. Register new entities explicitly in `src/database/database.config.ts` and follow the exact public imports checked by `scripts/check-boundaries.mjs`. Keep direct dependency versions in the pnpm default catalog, reference `catalog:` in `package.json`, and update the lockfile using pnpm.

## Generating a business module

The generator runs from the sibling **frontend** checkout. Preview initialization, sample cleanup and a scoped CRUD module:

```sh
cd ../gvueter-lite
pnpm run init:project -- --name my-admin --brand MyAdmin --edition Pro --db-name my_admin --port 3100 --dry-run
pnpm run clean:demo -- --dry-run
pnpm run gen:module -- --name contracts --label Contracts --subject Contract --fields 'title:string:required' --with-backend --apply-backend-wiring --with-data-scope --dry-run
```

Remove `--dry-run` to generate the CRUD module. Initialization and cleanup require `--apply`. The generator creates an entity, migration, service and identity controller alongside the frontend page and contracts. `--apply-backend-wiring` registers the permission and module. All generated endpoints require `manage:<Subject>`. With `--with-data-scope`, the controller sets the creator and department using the authenticated session. Lists and totals are restricted to visible creators. Reading, updating or deleting an out-of-scope row returns `404 RECORD_NOT_FOUND`. Review generated migrations before running them. [Developer guide](https://github.com/guoxk-me/gvueter-lite/blob/main/docs/guides/getting-started.md)

## Migrations and maintenance

Schema synchronization and automatic migrations are disabled. The API and CLI use the same database options and entity list. Commands build first and use `dist/database/data-source.js`.

```sh
pnpm migration:generate src/database/migrations/DescribeBusinessChange
pnpm migration:show
pnpm migration:run
pnpm migration:revert
```

Run or revert a migration only against its intended database. For existing deployments using host cron, set `SCHEDULER_ENABLED=false` while upgrading, apply the migration and remove duplicate host schedules before enabling the built-in scheduler. The CLI remains available for manual maintenance:

```sh
pnpm run maintenance:cleanup --dry-run
pnpm run maintenance:cleanup --sessions-days=7 --writes-days=7 --audit-days=90
```

The CLI defaults to seven-day retention for expired sessions and write receipts. Audit records are kept unless `--audit-days` is positive. Dry runs count matching rows. Once a write receipt expires, submitting its operation ID again counts as a new write.

## Production, reverse proxy and storage

With both repositories checked out side by side, set the required database and deployment variables. The production stack exposes the frontend at `127.0.0.1:8080` by default. Nginx forwards same-origin `/api/` requests with the original host. Use the deployment guide for public HTTPS, backups and restoration. [Production Compose](compose.prod.yaml) · [Deployment and backups](docs/deployment.md)

```sh
docker compose -f compose.prod.yaml up -d --build
docker compose -f compose.prod.yaml run --rm backend node node_modules/typeorm/cli.js migration:run -d dist/database/data-source.js
docker compose -f compose.prod.yaml run --rm backend node dist/commands/admin-init.js
```

A standalone production bundle needs `dist/`, `config/default.yaml`, production dependencies and `package.json`. Include `scripts/start-production.mjs` for `pnpm start:prod`. Compose reads its own environment. The database container listens on 5432. The development host mapping defaults to 15432. `pnpm db:stop` keeps the volume and its original database credentials.

The bundled one-proxy topology uses `TRUST_PROXY=1`. A directly exposed API uses `false`. Secure cookies are enabled in production. Plain HTTP development requires explicit cookie settings. Per-process IP rate limits default to 20 login requests, 30 uploads and 120 other writes per 60 seconds. A limited request returns 429 with `Retry-After`.

Local files live in a named volume mounted at `/app/uploads`. Preserve the old volume or bucket when switching storage providers. For S3, configure bucket, region and credentials; MinIO can use a custom endpoint and path-style addressing. Nginx allows 12 MiB requests by default. Match the proxy limit to application upload policy.

`GET /api/notifications/stream?authContext=…` uses the session cookie and emits `unread_updated`. A 25-second heartbeat checks session validity and preserves idle expiry. Events are delivered within the current backend process.

## Logging and health

Pino writes structured logs to stdout. Each request receives a server-generated `X-Request-Id`. Request summaries include method, route template, status and duration. Diagnostic logging redacts secrets and SQL and limits exception details. Successful health probes omit access logs.

`GET /health/live` checks process liveness. `GET /health/ready` checks the database and returns 503 if unavailable or shutting down. Readiness coalesces concurrent checks, with an 800 ms driver read timeout and a one-second response limit. The process closes HTTP, notification streams and logging on SIGTERM/SIGINT. The shutdown deadline defaults to ten seconds.

## Verification and release

```sh
pnpm verify
pnpm db:up
pnpm verify:all
pnpm run openapi:check
```

`verify` runs type checking, lint, formatting, module boundaries, unit tests, HTTP tests and the build. `verify:all` adds PostgreSQL integration, migration and ESM startup/shutdown checks, including startup from a production-only install. Install dependencies first so the pnpm store is available for the offline install. Integration uses random isolated local databases and cleans them up. Supply `TEST_DATABASE_PORT`, `TEST_DATABASE_USERNAME` and `TEST_DATABASE_PASSWORD` for a different local test account with database creation privileges. Husky runs static checks before commits.

For coordinated changes, push `gnester-lite/master`, wait for backend CI, then push `gvueter-lite/main`. The frontend `paired` job checks out the backend default branch, generates modules, validates contracts and runs browser smoke tests against PostgreSQL. [Backend CI](.github/workflows/ci.yml) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)

## Contributing and security

[Contribution guide](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Private vulnerability reporting](SECURITY.md) · [License](LICENSE)
