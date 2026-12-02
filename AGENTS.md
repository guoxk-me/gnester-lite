# Gnester Lite

## 模块边界

- 跨域操作放在 `src/modules/identity/` 编排。叶模块持有自己的实体和持久化，通过 service 和 types 提供能力。依赖方向由 `scripts/check-boundaries.mjs` 校验。
- 新实体显式登记到数据库配置，表结构变更同时提供可正反执行的 TypeORM 迁移。执行生产迁移前取得用户确认。

## 配置和依赖

- 入口调用 `readConfiguration` 校验并冻结配置。业务模块通过注入获取配置。可提交的默认值放在 `config/default.yaml`，密钥由环境变量提供。
- 直接依赖版本维护在 `pnpm-workspace.yaml` 默认 catalog，`package.json` 引用 `catalog:`。用项目声明的 pnpm 版本更新锁文件。

## 验证

- HTTP 契约变更后执行 `pnpm run openapi:export`，核对契约快照差异，再执行 `pnpm run openapi:check`。
- 使用 `pnpm run verify:all` 运行静态检查、构建、单测、HTTP 和 PostgreSQL 集成测试。测试库连接参数由 `test/fixtures/configuration.ts` 指定。
