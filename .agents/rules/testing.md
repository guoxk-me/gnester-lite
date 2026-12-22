---
description: Rules for Vitest unit/e2e/integration testing, linting, formatting, and Conventional Commits in gnester-lite.
---

# 测试、检查与提交规范

## 工具链与检查分级

| 级别     | 命令                     | 覆盖范围                                                                           |
| -------- | ------------------------ | ---------------------------------------------------------------------------------- |
| 静态检查 | `pnpm check`             | `typecheck` + `oxlint --type-aware` + `prettier --check .` + `check:boundaries`    |
| 常规验收 | `pnpm verify`            | `check` + `vitest` 单测 + HTTP E2E + `nest build` + commit/template 脚本单测       |
| 全量验收 | `pnpm run verify:all`    | `verify` + 真实 PostgreSQL 集成测试（连接参数见 `test/fixtures/configuration.ts`） |
| 契约检查 | `pnpm run openapi:check` | 校验编译后路由与 `openapi.json` 快照一致                                           |

## 测试编写规范

- **Schema 与 Service 单测**：为新字段补齐默认值、非法输入、空 PATCH 更新、边界值与异常错误码用例（参考 [examples/projects/projects.schemas.spec.ts](../../examples/projects/projects.schemas.spec.ts)）。
- **HTTP E2E 与集成测试**：接口认证、权限、400/403/404/409 错误语义通过 `pnpm test:e2e` 覆盖；涉及真实 SQL、事务锁、数据范围和迁移的逻辑通过 `pnpm test:integration` 验证。
- **精准格式化**：需要自动格式化修改的文件时，优先运行 `pnpm exec prettier --write <变更文件>`，避免 `pnpm format`（`prettier --write .`）无意改写无关文件；提交前再用 `pnpm check` 核实全仓格式通过。

## 提交与跨仓合入

- 提交信息须符合 Conventional Commits（由 [scripts/check-commit-msg.mjs](../../scripts/check-commit-msg.mjs) 校验）：首行 ≤ 100 字符，格式 `<type>(<scope>): <subject>`，允许 type：`feat`、`fix`、`docs`、`style`、`refactor`、`perf`、`test`、`build`、`ci`、`chore`、`revert`。
- 与配套前端联动的接口变更，先合入 `gnester-lite/master` 待 CI 通过，再到前端执行 `pnpm run check:contract -- --strict` 并合入前端 `main`。
