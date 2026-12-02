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

## 控制器与错误响应

- 从 `src/common/request-parsers.ts` 复用分页、文本、开关与请求体解析。显式保留接口各自的默认分页和上限。
- 字段校验通过 FieldValidator 收集 fieldErrors，再以已有提示抛出 HTTP 400 和 ERROR_CODES.VALIDATION_FAILED。所有 AppError 的 code 均须登记在 `src/common/error-codes.ts`，通过 ERROR_CODES 引用。

## 会话与写入

- 后台轮询、监控和事件流接口使用 `@SkipSessionActivity()`，使空闲过期只反映用户实际活动。
- 敏感写入按业务需要校验限流、数据范围（DataScopeService）和并发更新（如 findByIdForUpdate）。需要原子性的变更和审计日志在同一事务内完成。

## 前后端契约

- 调整路由或 DTO 后导出并检查 OpenAPI 快照，再到配套前端执行 `pnpm run check:contract -- --strict`，核对请求方法与路径。
