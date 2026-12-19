# Gnester Lite

## 模块边界

- 固定业务模块在 `AppModule` 的 `imports` 注册。可选模块在 `extensions.config.ts` 和 `extensionModules` 显式登记，分别检查核心和完整配置。
- 简单 CRUD 参考 [projects 示例](examples/projects)，在本模块用 `TypeOrmModule.forFeature` 和 `@InjectRepository`。示例也是 `pnpm gen:module` 的输入，保持它独立于运行时和正式迁移。
- 跨域操作放在 `src/modules/identity/` 编排。控制器只注入本业务需要的服务。多个模块或命令共享持久化时，拆出不加载控制器的 `*-data.module.ts`。
- 数据服务只访问所属模块的实体，通过 service 和 types 提供能力。数据层不反向依赖控制器或编排服务。依赖方向由 `scripts/check-boundaries.mjs` 校验。
- 新实体显式登记到数据库配置，表结构变更同时提供可正反执行的 TypeORM 迁移。执行生产迁移前取得用户确认。

## 配置和依赖

- 入口调用 `readConfiguration` 校验并冻结配置。业务模块通过注入获取配置。可提交的默认值放在 `config/default.yaml`，密钥由环境变量提供。
- 直接依赖版本维护在 `pnpm-workspace.yaml` 默认 catalog，`package.json` 引用 `catalog:`。用项目声明的 pnpm 版本更新锁文件。

## 验证

- HTTP 契约变更后执行 `pnpm run openapi:export`，核对契约快照差异，再执行 `pnpm run openapi:check`。
- 提交前用 `pnpm check` 运行类型、Lint、格式和边界检查。变更示例、注册位置或模板命令时用 `node --test scripts/template.test.mjs` 验证临时项目。
- 使用 `pnpm run verify:all` 运行静态检查、构建、单测、HTTP 和 PostgreSQL 集成测试。测试库连接参数由 `test/fixtures/configuration.ts` 指定。

## 控制器与错误响应

- 请求规则在所属模块的 `*.schemas.ts` 用 Zod 声明，通过 `schemaPipe` 校验。复用 `src/common/request-fields.ts` 的通用字段和 `request-parsers.ts` 的既有解析规则，保留各接口的分页默认值和上限。Swagger DTO 和控制器放在同一模块。
- 保留已有字段错误提示。校验管道通过 `FieldValidator` 收集 `fieldErrors`，以 HTTP 400 和 `ERROR_CODES.VALIDATION_FAILED` 返回。所有 `AppError` 的 code 均须登记在 `src/common/error-codes.ts`，通过 `ERROR_CODES` 引用。

## 会话与写入

- 新业务权限同时登记 `APP_SUBJECTS`、`PERMISSION_CATALOG` 和 `@RequirePermission`。共享目录的管理权限允许访问全部记录，需要数据范围时按[开发教程](docs/development.md#按人或部门隔离数据)补充归属和读写过滤。
- 后台轮询、监控和事件流接口使用 `@SkipSessionActivity()`，使空闲过期只反映用户实际活动。
- 敏感写入按业务需要校验限流、数据范围（DataScopeService）和并发更新（如 findByIdForUpdate）。需要原子性的变更和审计日志在同一事务内完成。

## 前后端契约

- 调整路由或 DTO 后导出并检查 OpenAPI 快照，再到配套前端执行 `pnpm run check:contract -- --strict`，核对请求方法与路径。
