# Gnester Lite

> NestJS 11 + Native ESM + Zod + TypeORM + PostgreSQL 18 + CASL + OpenAPI 管理后台后端模板。
> 本文件与 `.agents/` 面向**业务项目开发**；模板自身维护规范见 [docs/template-maintenance.md](docs/template-maintenance.md)。

## 不可违背红线

1. **依赖治理**：直接依赖统一维护在 `pnpm-workspace.yaml` 默认 `catalog`，`package.json` 仅写 `catalog:`，保持 `catalogMode: strict`，不手改 `pnpm-lock.yaml`。
2. **模块与依赖边界**：数据服务不得反向依赖控制器或编排服务；跨域写入统一放在 `src/modules/identity/`；调整目录或实体后必须通过 `pnpm run check:boundaries`。
3. **显式实体与可逆迁移**：新实体显式登记在 `src/database/database.config.ts`，禁止自动同步表结构；所有表结构变更须提供可正反执行的 TypeORM 迁移；**执行生产迁移前必须取得用户明确确认**。
4. **契约与错误码**：请求通过 `*.schemas.ts`（Zod）+ `schemaPipe` 校验；业务 `AppError` 必须引用 `src/common/error-codes.ts` 的 `ERROR_CODES`；HTTP 变更后运行 `pnpm run openapi:export` 与 `pnpm run openapi:check`。
5. **权限与数据范围**：业务权限须同步登记 `APP_SUBJECTS`、`PERMISSION_CATALOG` 与 `@RequirePermission`；行级归属由服务端会话写入，绝不信任客户端传入的归属字段。
6. **生成器默认行为**：本仓 `pnpm gen:module` 与 `pnpm init:project` **默认仅预览**，必须显式加 `--apply` 才会落盘。

## 先读后写（任务路由）

修改代码前，按任务类型先读取对应 `.agents/rules/` 文件（不依赖工具自动加载）：

| 当前任务                                       | 必须先阅读                                                                                                                                     |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 任何代码新增、修改或重构                       | [.agents/rules/coding-standards.md](.agents/rules/coding-standards.md)、[.agents/rules/feature-delivery.md](.agents/rules/feature-delivery.md) |
| 新增/调整模块、扩展、配置或依赖                | [.agents/rules/architecture-and-boundaries.md](.agents/rules/architecture-and-boundaries.md)                                                   |
| 新增/修改控制器、Zod Schema、DTO 或 OpenAPI    | [.agents/rules/api-and-validation.md](.agents/rules/api-and-validation.md)                                                                     |
| 修改实体、迁移、权限、会话、数据范围或 AI 网关 | [.agents/rules/database-and-security.md](.agents/rules/database-and-security.md)                                                               |
| 编写单测、E2E、PostgreSQL 集成测试或准备提交   | [.agents/rules/testing.md](.agents/rules/testing.md)                                                                                           |

## Skills（`.agents/skills/`）

| Skill                                                                  | 触发场景                                                        |
| ---------------------------------------------------------------------- | --------------------------------------------------------------- |
| [feature-dev-assistant](.agents/skills/feature-dev-assistant/SKILL.md) | 统筹分析/日常增量/完整模块开发、查询已有公共能力与收尾 DoD 反查 |
| [new-business-module](.agents/skills/new-business-module/SKILL.md)     | 新增 CRUD 业务模块（生成器或手工 4 处登记 + 权限/数据范围）     |
| [database-migration](.agents/skills/database-migration/SKILL.md)       | 实体变更、生成并审阅可逆 TypeORM 迁移                           |
| [openapi-contract-sync](.agents/skills/openapi-contract-sync/SKILL.md) | HTTP 路由或 DTO 变更后导出快照、核对字段与前端严格契约          |

## 核心验证命令

- 静态检查（类型 + Oxlint + Prettier + 边界）：`pnpm check`
- 常规交付验收（含单测、HTTP E2E、构建与模板脚本测试）：`pnpm verify`
- 全量验收（含真实 PostgreSQL 集成测试）：`pnpm run verify:all`
- OpenAPI 契约检查：`pnpm run openapi:check`

## 延伸阅读

- 业务开发教程：[docs/development.md](docs/development.md) · 使用参考：[docs/reference.md](docs/reference.md)
- 贡献与提交规范：[CONTRIBUTING.md](CONTRIBUTING.md) · 模板维护：[docs/template-maintenance.md](docs/template-maintenance.md)
