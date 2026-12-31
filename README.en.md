# Gnester Lite

<img src="docs/brand/logo.svg" width="64" height="64" alt="" />

[中文](README.md) · English · [Use this template](https://github.com/guoxk-me/gnester-lite/generate) · [Gvueter Lite](https://github.com/guoxk-me/gvueter-lite) · [Frontend demo with mock data](https://gvueter-lite-mock.vercel.app)

A lightweight NestJS backend template based on the [Nest TypeScript Starter](https://github.com/nestjs/typescript-starter). It uses strict TypeScript, native ESM, TypeORM and PostgreSQL. Cookie sessions, role permissions, data scopes and audit logs are included. The backend works independently or with Gvueter Lite.

## Local quick start

Use Node.js 24.22.0 or later in the 24.x line, pnpm 12.25.1 and Docker Compose. To use an existing local PostgreSQL 18 instance, set `DATABASE_*` in `.env` and skip `db:up`. Check the development database target before applying migrations.

```sh
pnpm install --frozen-lockfile
test -f .env || cp .env.example .env
pnpm db:up
pnpm migration:run
pnpm admin:init
pnpm start:dev
```

- Check [readiness](http://127.0.0.1:3000/health/ready) for `{"status":"ok"}`. Development exposes [Swagger](http://127.0.0.1:3000/docs) and [OpenAPI JSON](http://127.0.0.1:3000/docs-json).
- The initializer creates `admin` and prints the temporary password once. Change it on first login through a same-origin frontend. Running `pnpm admin:recover admin` in a trusted terminal revokes that account’s sessions and issues a new password.
- On subsequent starts, run `pnpm db:up`, review and apply any pending migrations, then run `pnpm start:dev`. Use `pnpm db:stop` to keep the database volume.

## Selecting extensions

Standard extensions are enabled by default. The [AI assistant](docs/reference.en.md#ai-assistant) for Gvueter requires `APP_EXTENSIONS=all,ai` and `AI_API_KEY`. Use `APP_EXTENSIONS=none pnpm start:dev` for the core API or `APP_EXTENSIONS=dicts,jobs pnpm start:dev` for core plus dictionaries and scheduled jobs. See [available extensions](docs/reference.en.md#selecting-extensions).

## Your first module

Run these commands from the backend checkout. Initialize a new project before copying `.env` or creating the database volume. Both commands preview by default. Append `--apply` to write files.

```sh
pnpm init:project -- --name my-admin --db-name my_admin --port 3100
pnpm gen:module -- --name projects --subject Project --label Projects
```

The [projects example](examples/projects) includes paginated search, detail, create, partial update, delete and a reversible migration. It stays out of the running application until installed. Review the migration, assign role permissions and refresh the contract as described in the [module guide](docs/reference.en.md#generating-a-business-module).

## Verification and documentation

Run `pnpm check` for static checks and `pnpm verify:all` for the full build, generator, unit, HTTP and isolated PostgreSQL tests. Use `pnpm openapi:check` to verify the [API snapshot](openapi.json).

- [Reference](docs/reference.en.md) · [Development tutorial in Chinese](docs/development.md) · [Deployment and backups](docs/deployment.md)
- [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Security](SECURITY.md) · [MIT license](LICENSE)
