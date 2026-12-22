---
description: Change-impact delivery checklist and confirmation gates for daily and full-feature backend work in gnester-lite.
---

# 关联交付与确认门

## 按改动类型自动检查（存在影响才同步，尊重用户限定范围）

| 当你修改了                         | 必须同时检查                                                                                                                                                    |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 数据库实体                         | `src/database/database.config.ts` 实体登记、可逆 TypeORM 迁移、非空列历史数据回填、`scripts/check-boundaries.mjs`                                               |
| 新增或调整 HTTP 接口               | `*.schemas.ts` 校验、`*.dto.ts` Swagger 定义、`@RequirePermission` / `@SuperAdminOnly()`、`openapi.json` 快照、单测与 E2E                                       |
| 修改接口返回字段或错误码           | `src/common/error-codes.ts` 登记、OpenAPI 快照、配套前端 Zod 契约与页面消费方                                                                                   |
| 涉及敏感写入（增/改/删/重置/授权） | 限流、`DataScopeService` 数据范围、并发更新（`findByIdForUpdate`）、同事务原子写入与审计日志                                                                    |
| 新增业务模块或扩展                 | `AppModule` 或 `src/config/extensions.config.ts`、`scripts/check-boundaries.mjs`、`src/modules/access/access.types.ts`、`APP_EXTENSIONS=none` 与 `all` 两种装配 |
| 修改列表查询字段或筛选条件         | 分页默认值与上限、搜索通配符转义、对应导出逻辑（如存在）与查询索引                                                                                              |
| 修改配置项或环境变量               | `src/config/*.config.ts` 校验冻结、`config/default.yaml`、`.env.example`                                                                                        |
| 修改公共工具或共享数据服务         | 所有调用方、`*-data.module.ts` 边界与既有单测                                                                                                                   |

## 确认门（默认执行 vs 必须先确认）

| 操作类型                                                                                         | 行为                         |
| ------------------------------------------------------------------------------------------------ | ---------------------------- |
| 检索已有代码、复用现有公共能力、补齐 Schema/DTO/单测、导出并校验 OpenAPI、运行本地静态检查与单测 | **直接执行**                 |
| 需求存在关键业务歧义、枚举/状态机/权限策略未明确                                                 | **先确认**，不编造业务规则   |
| 破坏性数据库结构变更（删表、删列、非空列改造）或破坏性公共 API 变更                              | **先确认**                   |
| 认证、会话、RBAC 或数据范围策略调整，或大范围跨模块重构                                          | **先确认**                   |
| 对生产数据库执行迁移或数据变更                                                                   | **必须单独取得用户明确确认** |

## 禁止默默省略

- 未经用户明确裁剪，改动 HTTP 接口后不得跳过 `pnpm run openapi:export && pnpm run openapi:check`。
- 交付汇报必须明确区分：**已执行的检查**、**未验证项及原因**（例如缺少本地 PostgreSQL 时明确标注未跑 `test:integration`）。
