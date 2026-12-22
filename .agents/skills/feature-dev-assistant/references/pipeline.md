# Gnester Lite 完整功能开发流程

仅在**完整开发模式**（新增完整业务模块或跨表/权限改造）下按此流程推进；纯接口调整或无表变更场景自动跳过不适用阶段。

```text
阶段 1 需求与边界确认 ─► 阶段 2 数据模型与契约设计 ─► 阶段 3 模块与迁移实现
  ─► 阶段 4 权限与安全接入 ─► 阶段 5 OpenAPI 与测试补齐 ─► 阶段 6 门禁验收与交付
```

## 阶段 1：需求与边界确认

- **必读**：`AGENTS.md`、[capabilities.md](capabilities.md)。
- **明确项**：核心资源名、是否固定模块还是 `APP_EXTENSIONS` 可选扩展、操作权限粒度（`manage` vs 细分 CRUD）、是否需要行级 `DataScopeService`、是否记录审计日志。
- **确认门**：存在关键业务规则、权限或破坏性表结构歧义时先向用户确认，无歧义直接进入阶段 2。

## 阶段 2：数据模型与契约设计

- **必读**：`api-and-validation.md`、`database-and-security.md`。
- **产出**：表字段与索引草案、路由清单、Zod Schema 规则（创建默认值 vs PATCH 局部更新）、业务错误码与返回 DTO。
- **决策**：确定使用 `pnpm gen:module`（或前端 `--with-backend` 联合生成，二选一）还是手工搭建。

## 阶段 3：模块与迁移实现

- 遵循 [new-business-module](../../new-business-module/SKILL.md) 与 [database-migration](../../database-migration/SKILL.md)。
- 完成实体、可逆迁移、Schema、DTO、Service、Controller、Module，以及 4 处登记（`AppModule`/`extensions.config.ts`、`database.config.ts`、`check-boundaries.mjs`、`access.types.ts`）。
- 跨域写入统一收口到 `src/modules/identity/`。

## 阶段 4：权限与安全接入

- 控制器标注 `@RequirePermission`（或 `@SuperAdminOnly`）；后台轮询/SSE 标注 `@SkipSessionActivity()`。
- 行级资源接入 `DataScopeService.resolveDataScope`，确保列表、总数、详情、更新、删除全部受控且越界返回 `404 RECORD_NOT_FOUND`。
- 敏感写入确认事务边界、并发锁与审计日志。

## 阶段 5：OpenAPI 与测试补齐

- 运行 `pnpm run openapi:export && pnpm run openapi:check`（详参 [openapi-contract-sync](../../openapi-contract-sync/SKILL.md)）。
- 补齐 `*.schemas.spec.ts`、核心 Service 单测及必要的 HTTP E2E / PostgreSQL 集成测试。

## 阶段 6：门禁验收与交付

- 格式化修改文件：`pnpm exec prettier --write <变更文件>`。
- 依次运行：`pnpm check && pnpm test && pnpm test:e2e && pnpm run openapi:check`（本地有 PostgreSQL 时补跑 `pnpm test:integration`）。
- 如实汇报变更文件、已通过检查与未验证项。
