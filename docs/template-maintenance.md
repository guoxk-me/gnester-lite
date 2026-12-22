# 模板自身维护指南（Maintainers Only）

> 本文件仅面向维护 `gnester-lite` 模板仓库本身的作者。使用本模板开发业务项目的开发者请阅读 [AGENTS.md](../AGENTS.md) 与 [开发教程](development.md)。

## 1. 示例与脚手架生成器

- [examples/projects](../examples/projects) 同时承担 CRUD 教学样例与 `pnpm gen:module` 模板源双重职责：
  - 必须参与类型检查与单测，但**禁止**接入默认 `AppModule` 运行时或正式数据库迁移目录。
- [scripts/template.mjs](../scripts/template.mjs) 驱动 `init:project` 与 `gen:module`，两个命令均**默认仅预览**，传 `--apply` 才落盘。
- [scripts/paired-module.mjs](../scripts/paired-module.mjs) 供配套前端（`gvueter` / `gvueter-lite`）的 `gen:module --with-backend` 加载；[scripts/module-registration.mjs](../scripts/module-registration.mjs) 负责独立生成与联合生成的重名冲突检查。
- 修改示例、模板脚本、注册点或边界清单后，必须运行：
  ```sh
  node --test scripts/template.test.mjs scripts/check-boundaries.test.mjs scripts/check-commit-msg.test.mjs
  ```

## 2. 跨仓联调与 `g-cli` 对齐

- `g-cli` 通过 `gh:guoxk-me/gnester-lite#master` 拉取本模板（默认分支为 `master`）。
- 两套前端（`gvueter`、`gvueter-lite`）的配对 CI 均检出本仓 `master` 并执行模块生成与真实浏览器联调。涉及前后端契约或 `paired-module.mjs` 变更时：
  1. 先合入 `gnester-lite/master` 并确认 CI（含 PostgreSQL 集成测试与 `openapi:check`）通过；
  2. 再验证并合入 `gvueter/main` 与 `gvueter-lite/main`。
- 调整 `APP_EXTENSIONS` 默认值、`config/default.yaml` 的 `extensions:` 格式或初始化参数时，需同步核对 `g-cli/src/init.ts` 的全栈初始化逻辑。

## 3. 规范防漂移同步清单

| 模板变更类型                                       | 必须同步检查                                                                                                                          |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 增删 `scripts/check-boundaries.mjs` 规则或模块分层 | [AGENTS.md](../AGENTS.md) · [.agents/rules/architecture-and-boundaries.md](../.agents/rules/architecture-and-boundaries.md)           |
| 增删公共能力（`src/common/`、`identity/`）         | [.agents/skills/feature-dev-assistant/references/capabilities.md](../.agents/skills/feature-dev-assistant/references/capabilities.md) |
| 变更 `template.mjs` / `paired-module.mjs` 参数     | [.agents/skills/new-business-module/SKILL.md](../.agents/skills/new-business-module/SKILL.md) · [docs/development.md](development.md) |
| 变更 `package.json` 验收脚本或 Node/pnpm 版本      | [AGENTS.md](../AGENTS.md) · [CONTRIBUTING.md](../CONTRIBUTING.md) · [.agents/rules/testing.md](../.agents/rules/testing.md)           |
