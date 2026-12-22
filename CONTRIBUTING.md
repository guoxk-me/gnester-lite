# Contributing / 参与贡献

Use Node 24.22.0 or later in the 24.x line and pnpm 12.25.1. Use Docker for local PostgreSQL 18.

## Local development / 本地开发

```sh
pnpm install --frozen-lockfile
test -f .env || cp .env.example .env
pnpm db:up
pnpm migration:run
pnpm admin:init
pnpm start:dev
```

## Template development / 模板开发

Start with the [CRUD example](examples/projects) or preview `pnpm gen:module -- --name projects --subject Project`. The example also supplies the generator templates. Keep it out of the default application and run `node --test scripts/template.test.mjs` after changing the CLI or registration points.

[开发教程](docs/development.md)包含独立初始化、生成业务模块、权限、迁移和配置扩展。两个后端命令均默认预览。按角色、用户或部门限制可见范围时，验证列表、计数和单条读写。模板仓库自身维护约束见[模板维护指南](docs/template-maintenance.md)。

## Review / 提交检查

Coordinate cross-domain writes in src/modules/identity. Register entities and supply reversible TypeORM migrations. Validate and freeze configuration at startup. After HTTP changes, run pnpm run openapi:export, inspect the snapshot and run the strict frontend contract check. Manage direct dependency versions in the default pnpm catalog. Follow [AGENTS.md](AGENTS.md) and `.agents/` rules/skills for module boundaries, coding standards, and project conventions.

```sh
pnpm run verify:all
pnpm run openapi:check
```

Use a Conventional Commit subject such as `fix(session): restore after reconnect`. Supported types are feat, fix, docs, style, refactor, perf, test, build, ci, chore and revert. Include the checks you ran in the pull request. For paired changes, land the backend on `master`, wait for CI and then land the frontend on `main`.

从上方命令启动开发环境并运行对应检查。依赖版本统一维护在 pnpm catalog 中。跨仓接口变更先合入后端，待 CI 通过，再用前端严格契约检查核对接口。参与讨论请遵守[行为准则](CODE_OF_CONDUCT.md)，安全问题请参阅[上报方式](SECURITY.md)。
