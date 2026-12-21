# Gnester Lite reference

[Quick start](../README.en.md) · [中文](reference.md)

```mermaid
flowchart LR
    Browser --> Edge[Caddy or Nginx over HTTPS]
    Edge --> Web[Vue static assets]
    Edge --> API[Same-origin NestJS API]
    API --> DB[(PostgreSQL)]
    API --> Files[Local volume or S3]
```

## Selecting extensions

The default `all` enables the standard API used by `gvueter`. Run `APP_EXTENSIONS=none pnpm start:dev` for the core API used by `gvueter-lite`. Core includes health checks, authentication, sessions, users, roles, login security, audit logs, settings, upload and file content. Existing department scopes, authenticator challenges, recovery codes and file references remain active.

Use `extensions: []` or a list such as `extensions: [dicts, jobs]` in [default.yaml](../config/default.yaml). `APP_EXTENSIONS` replaces the list with `all`, `none` or comma-separated names. HTTP and database commands reject unknown names, duplicates and blank values. Restart all instances after changing the list.

- `departments`, `dicts`, `dashboard` and `system-monitor` enable department management, dictionaries, dashboard statistics and monitoring respectively.
- `imports` enables user imports. Add `dicts` for dictionary item imports.
- `notifications` enables the inbox, announcements, SSE, security alerts and export notices. Revocation, password resets and auditing still run without it.
- `jobs` enables scheduled jobs. Use `SCHEDULER_ENABLED=false` to retain manual runs while disabling polling. Arrange external cleanup when disabling scheduled maintenance.
- `tasks` enables the export queue and worker independently of scheduled jobs and notifications. Finish pending work before disabling it. Polling resumes when enabled again.
- `file-management` adds listing, statistics, references and deletion. S3 uses the independent storage configuration. Keep credentials for historical objects when switching to local uploads.

[AppModule](../src/app.module.ts) selects the active controllers and providers. Entity registration, migrations and permission definitions remain shared. Swagger reflects the selected API. Offline export includes `all,ai` by default. After building, run `node dist/commands/openapi-export.js --extensions none --out dist/openapi-core.json` to inspect core separately.

## AI assistant

Run migrations and configure `APP_EXTENSIONS=all,ai` and a server-only `AI_API_KEY` to enable the assistant. The default is DeepSeek at `https://api.deepseek.com` with `deepseek-flash`. To select a compatible Chat Completions service, set `AI_BASE_URL`, `AI_MODEL` and optionally `AI_SUMMARY_MODEL`. See [default.yaml](../config/default.yaml) for output, request and daily usage limits. Usage is settled from provider responses on UTC days. If the extension is enabled, the server requires the key at startup.

The [Vercel AI SDK adapter](../src/modules/ai/providers/ai-sdk.provider.ts) connects directly to the configured endpoint. It requires no Vercel account or gateway. The optional `AI_PROVIDER` defaults to `deepseek` for `api.deepseek.com`, `openai` for `api.openai.com` and `openai-compatible` for other hosts. For OpenAI, set `AI_PROVIDER=openai` and specify a Chat Completions model in `AI_MODEL`. The default OpenAI endpoint is `https://api.openai.com/v1`. For a proxy, set `AI_BASE_URL` and select the adapter with `AI_PROVIDER`.

`ToolLoopAgent` uses server-side history for each turn. The SSE `tool-call` event includes an `approvalId` for writes. The browser requests approval for the exact tool and arguments, records the outcome and continues the conversation. Reopen the assistant to resume after closing the page.

Signed-in clients can query `GET /api/ai/status`. All other assistant routes require `read:Ai` and enforce ownership, including for super administrators. The browser submits approved writes to existing APIs under the user's own permissions and data scope. Keep SSE buffering disabled. The provider receives user requests, page context and filtered tool outputs. PostgreSQL stores each conversation, tool arguments and outcomes. Deleting a conversation preserves audit records and usage totals. History search works without the optional `pg_trgm` index.

## API capabilities

Omitting `permissions` gives a new role no permissions and preserves an existing role’s grants on update. An explicit `[]` clears them. An invalid announcement audience returns HTTP 400 without sending notifications. Only an omitted `targetScope` defaults to `all`. Targeted announcements require a nonempty list of UUIDs.

| Area                              | Endpoints and behavior                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sessions and profile              | `/api/auth/session`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/change-password`, `/api/auth/profile` and `/api/auth/sessions` support session recovery, login, password changes, profile edits and device revocation. Writes use the current cookie and auth context.                                                                                                                                                               |
| Screen lock and login security    | `POST /api/auth/verify-password` verifies the current user. Login and verification share rate limits and the 15-minute account failure window. Hitting the threshold revokes the current session and returns `429 LOGIN_RETRY_LATER`. Audit readers may inspect `/api/security/login-overview` and `/api/security/failed-logins`. A super administrator can unlock accounts at `POST /api/security/login-locks/:id/unlock`.                 |
| Administration                    | Super administrators manage users, roles, permission grants and global sessions through `/api/users`, `/api/roles` and `/api/sessions`. Departments support member management. Data scopes include all, department and descendants, department, self and selected departments. Files, announcements, departments and audit access apply scope alongside feature permissions.                                                                |
| Monitoring and dashboard          | `GET /api/system/monitor` returns process, CPU, memory, database and storage metrics. Snapshots are shared for three seconds. Audit counts use a PostgreSQL estimate at 10,000 estimated rows. Polling preserves idle expiry. `GET /api/dashboard/overview?days=7` also accepts 30. Global statistics require audit read permission and all-data scope.                                                                                     |
| Scheduled jobs                    | Super administrators can list (`GET /api/jobs`), configure (`PATCH /api/jobs/:id`), trigger (`POST /api/jobs/:id/run`) and inspect history (`GET /api/jobs/:id/runs`). The frontend page is `/system/jobs`. Jobs clean expired sessions, completed write receipts, audit logs and job execution history. Audit cleanup is disabled initially. A PostgreSQL session advisory lock prevents concurrent runs of the same job across instances. |
| Audit and import                  | `GET /api/audit-logs` and `/api/audit-logs/export` apply the same filters and scope. CSV exports cap at 5,000 rows and return `X-Export-Truncated: true` if more match. User imports require super admin. Dictionary imports require `manage:Dict`. Both accept 1–500 rows and report per-row failures.                                                                                                                                     |
| Settings, notifications and files | Public settings expose branding and upload policy. `manage:Setting` permits GET, PATCH and PUT on `/api/settings`. PATCH merges edited fields and preserves unrelated concurrent changes. PUT accepts a full configuration. `?include=watermark` includes optional watermark configuration. Announcements can target users or roles. Files support local and S3-compatible storage.                                                         |

Development and test expose Swagger at `/docs` and `/docs-json`. The offline snapshot includes parameters, schemas and media types for file download, CSV and SSE. Run `pnpm run openapi:export` after contract changes, then `pnpm run openapi:check`. Both work without a database connection. [OpenAPI snapshot](../openapi.json)

## Configuration and directories

Configuration precedence is process environment, development `.env`, `config/default.yaml`, then section defaults. Production uses injected environment variables. Tests pass explicit inputs. Unknown YAML fields, duplicate keys and invalid overrides fail at startup. An empty `AUTHENTICATOR_KEY` leaves enrollment disabled. YAML is checked before overrides. When upgrading, set `storage.maxFileSizeMb` to a number from 1 to 100 MiB or omit it for the 10 MiB default.

[readConfiguration](../src/config/configuration.ts) validates and freezes a snapshot per entry. [registerConfiguration](../src/config/config.module.ts) uses Nest's `registerAs` for `database` and `logging`. The HTTP application also registers `http`, `auth`, `storage`, `extensions`, `scheduler` and `rateLimit`. Database commands can omit the HTTP settings. Supplied overrides are always validated. Each group owns its Zod rules and environment overrides in [src/config](../src/config/). For an example of typed injection with `getConfigToken` and `ConfigType`, see [scheduler.config.ts](../src/config/scheduler.config.ts) and [JobsAdminService](../src/modules/identity/jobs-admin.service.ts). Keep credentials out of YAML. See [.env.example](../.env.example) for the available settings.

| Setting                                                                                                     | Purpose                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `NODE_ENV`, `HOST`, `PORT`                                                                                  | Runtime mode and HTTP listener. Ports must be 1–65535.                                                                         |
| `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USERNAME`, `DATABASE_PASSWORD`, `DATABASE_SSL` | PostgreSQL connection. Supply the password through environment configuration. SSL accepts `true` or `false`.                   |
| `SCHEDULER_ENABLED`, `SCHEDULER_POLL_INTERVAL_MS`                                                           | Enable automatic maintenance and set the polling interval. The default interval is 30,000 ms, within a 5,000–300,000 ms range. |
| `LOG_LEVEL`, `LOG_FORMAT`                                                                                   | Development defaults to debug/pretty. Production and tests default to info/json. Pretty logging uses a development dependency. |

`src/main.ts` reads configuration, starts logging and creates the Nest application. [HTTP setup](../src/bootstrap/http.ts) applies request logging, security headers, rate limits and body parsers in order. [ApplicationLifecycle](../src/bootstrap/lifecycle.ts) handles process failures, shutdown signals and the final log flush. `src/config/` validates settings. `src/database/` registers entities and owns the migration entry point. `src/modules/identity/` orchestrates permissions, scopes and transactions across leaf modules. Each leaf owns its entity and repository and exposes its module, service and types. The jobs module owns schedules and run history. The tasks module owns the export queue and its worker. Migration `1764850000000-CreateScheduledJobsTables.ts` creates both tables and seeds four jobs. `src/common/` contains neutral contracts and shared maintenance logic. Commands live under `src/commands/`.

[AppModule](../src/app.module.ts) imports each feature module. Keep controllers and request schemas in the feature directory. [DictsModule](../src/modules/dicts/dicts.module.ts) shows how to query a local service directly and delegate audited writes to a coordinator in `identity`. Extract a data module only when another feature or a command needs the same persistence service. For example, the administrator CLI imports [UsersDataModule](../src/modules/users/users-data.module.ts) without loading HTTP routes. Data services own their entities and never import controllers or coordinators. Cross-module transactions pass the same `EntityManager` to each service.

Register new entities explicitly in `src/database/database.config.ts` and follow the exact public imports checked by `scripts/check-boundaries.mjs`. Keep direct dependency versions in the pnpm default catalog, reference `catalog:` in `package.json`, and update the lockfile using pnpm.

## Request validation and responses

Follow `listItems` in [DictsController](../src/modules/dicts/dicts.controller.ts). Define accepted fields in the feature's [Zod schemas](../src/modules/dicts/dicts.schemas.ts), infer inputs with `z.infer`, and bind them with `@Query(schemaPipe(...))` or `@Body(schemaPipe(...))`. Repeated scalar filters return HTTP 400 with `fieldErrors`. Standard validation errors use `AppError.validation` and keep the first message for each field. Imports report errors per row. Checks that depend on stored state run inside the transaction.

Combine [paginationSchema](../src/common/request-fields.ts) with feature filters using `.and(...)`. The defaults are page 1 and 20 records per page, capped at page 10000 and 100 records. Dictionary items default to 50 records. Account activity defaults to 10 and caps at 50. Department member queries reject unsafe page numbers or offsets with HTTP 400 but have no other page-number cap.

Keep [Swagger DTOs](../src/modules/dicts/dicts.dto.ts) next to the controller and reuse domain types and enums. Use `@ApiPagination()` for query parameters, `@ApiData(DictItemDto, 200, 'page')` for `data.records` and `data.total`, and `@ApiDeleted()` for deletion results. Services use [pagination types](../src/common/pagination.ts) without importing HTTP schemas.

## Generating a business module

The backend CLI previews changes by default. `pnpm init:project -- --name my-admin --db-name my_admin --port 3100 --apply` sets the package and Compose names, the YAML defaults and the sample environment. Existing `.env` files and database volumes are untouched.

To install the standalone [example](../examples/projects), run the following in a development checkout against an isolated database.

```sh
pnpm gen:module -- --name projects --subject Project --label Projects --apply
pnpm check
pnpm migration:show
# Review the new migration before applying it.
pnpm migration:run
pnpm openapi:export
pnpm openapi:check
```

The CLI registers the module, entity, boundary checks and `manage:Project` permission. Grant it to an appropriate role to allow all five operations on the shared collection. The example has no per-owner filters. The sample itself stays outside the production build.

For a frontend page, custom fields or ownership filters, use the paired generator in the sibling **frontend** checkout. Choose one generator per module. Preview the paired workflow with these commands.

```sh
cd ../gvueter-lite
pnpm run init:project -- --name my-admin --brand MyAdmin --edition Pro --db-name my_admin --port 3100 --dry-run
pnpm run clean:demo -- --dry-run
pnpm run gen:module -- --name contracts --label Contracts --subject Contract --fields 'title:string:required' --with-backend --apply-backend-wiring --with-data-scope --dry-run
```

Both frontend generators load the [backend generator](../scripts/paired-module.mjs) from the trusted backend checkout. Install dependencies in both repositories first. The standalone and paired commands check permission ownership, routes, database names and DTO names even for disabled extensions. Save local edits before using `--force` to refresh the same module. Existing migrations are preserved. PATCH updates only supplied fields and rejects empty changes.

Use `--with-backend --apply-backend-wiring --force --crud-permissions` to split a module's `manage` permission. Existing roles show all four actions immediately. The selected grants are stored when an administrator saves the permissions. The generator refuses the reverse switch because a read-only role cannot safely become a manager. Review the affected roles and migrate their grants and the permission catalog separately if you need to combine actions.

Remove `--dry-run` to generate the CRUD module. Initialization and cleanup require `--apply`. The generator creates a migration and places the controller, entity and service under `src/modules/<name>/` alongside the feature module. It also creates the frontend page and contracts. `--apply-backend-wiring` registers the permission and imports the feature in `AppModule`. By default all endpoints require `manage:<Subject>`. Use `--crud-permissions` for separate grants. With `--with-data-scope`, the controller sets the creator and department using the authenticated session. Lists and totals are restricted to visible creators. Reading, updating or deleting an out-of-scope row returns `404 RECORD_NOT_FOUND`. Review generated migrations before running them. [Developer guide](https://github.com/guoxk-me/gvueter-lite/blob/main/docs/guides/getting-started.md)

## Registering an entity

1. Add the entity to its owning module, register it in `databaseSchema()` in [database.config.ts](../src/database/database.config.ts), and add its exact path to `registeredEntities` in [the boundary checker](../scripts/check-boundaries.mjs). The HTTP process and standalone migration CLI share this list.
2. Add `TypeOrmModule.forFeature([DictTypeEntity, DictItemEntity])` to the module imports, as in [DictsModule](../src/modules/dicts/dicts.module.ts).
3. Use `@InjectRepository(DictTypeEntity)` for ordinary reads and writes. Inside a transaction, use the caller’s `manager.getRepository(DictTypeEntity)` so reads, locks, updates and audit writes share one connection. See [DictsService](../src/modules/dicts/dicts.service.ts).
4. Generate and review a migration, then verify both directions and transaction rollback in an isolated database.

Use [isPostgresError](../src/common/postgres-error.ts) to match the SQLSTATE and the expected constraint before returning a business error. Let unrelated errors reach the global filter for redacted diagnostics.

## Migrations and maintenance

Schema synchronization and automatic migrations are disabled. The API and CLI use the same database options and entity list. Commands build first and use `dist/database/data-source.js`.

```sh
pnpm migration:generate src/database/migrations/DescribeBusinessChange
pnpm migration:show
pnpm migration:run
pnpm migration:revert
```

Before starting the upgraded API, apply `1765000000000-ResourceTasks` and `1765050000000-GuardSiteLogoReferences` in order. Preserve the original `Host` header so the API can distinguish external HTTPS logos from local files when the URL changes. Use relative paths for local files on sites with multiple domains. Existing matching links stay protected until their URL changes because the original host is unknown.

Run or revert a migration only against its intended database. For existing deployments using host cron, set `SCHEDULER_ENABLED=false` while upgrading, apply the migration and remove duplicate host schedules before enabling the built-in scheduler. The CLI remains available for manual maintenance:

```sh
pnpm run maintenance:cleanup --dry-run
pnpm run maintenance:cleanup --sessions-days=7 --writes-days=7 --audit-days=90
```

The CLI defaults to seven-day retention for expired sessions and write receipts. Audit records are kept unless `--audit-days` is positive. Dry runs count matching rows. Once a write receipt expires, submitting its operation ID again counts as a new write.

## Production, reverse proxy and storage

With both repositories checked out side by side, set the required database and deployment variables. The production stack exposes the frontend at `127.0.0.1:8080` by default. Nginx forwards same-origin `/api/` requests with the original host. Use the deployment guide for public HTTPS, backups and restoration. [Production Compose](../compose.prod.yaml) · [Deployment and backups](../docs/deployment.md)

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
pnpm check
pnpm db:up
pnpm verify:all
pnpm run openapi:check
```

`verify` runs type checking, lint, formatting, module boundaries, unit tests, HTTP tests, the build and CLI tests. `verify:all` adds PostgreSQL integration, migration and ESM startup/shutdown checks, including startup from a production-only install. Install dependencies first so the pnpm store is available for the offline install. Integration uses random isolated local databases and cleans them up. Supply `TEST_DATABASE_PORT`, `TEST_DATABASE_USERNAME` and `TEST_DATABASE_PASSWORD` for a different local test account with database creation privileges. Husky runs static checks before commits.

For coordinated changes, push `gnester-lite/master`, wait for backend CI, then push `gvueter-lite/main`. The frontend `paired` job checks out the backend default branch, generates modules, validates contracts and runs browser smoke tests against PostgreSQL. [Backend CI](../.github/workflows/ci.yml) · [Changelog](../CHANGELOG.md) · [MIT license](../LICENSE)
