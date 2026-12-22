---
description: Rules for TypeORM entities, reversible migrations, RBAC permissions, DataScopeService, sessions, and AI gateway security in gnester-lite.
---

# 数据库、权限与安全

## 实体与迁移

- 所有新实体必须显式登记到 [src/database/database.config.ts](../../src/database/database.config.ts) 的 `entities`（HTTP 服务与 CLI 共享此清单），并同步登记至 [scripts/check-boundaries.mjs](../../scripts/check-boundaries.mjs) 的 `registeredEntities`。
- 禁止启用自动同步表结构。表结构变更必须提供可正反执行（`up`/`down`）的 TypeORM 迁移；已发布的迁移不可原地修改。
- 新增非空列前必须明确历史数据回填方案；任何生产环境迁移执行前必须取得用户明确确认。

## 权限与数据范围

- 新业务权限须三处同步登记：[src/modules/access/access.types.ts](../../src/modules/access/access.types.ts) 的 `APP_SUBJECTS`、`PERMISSION_CATALOG`，以及控制器上的 `@RequirePermission`（系统级管理接口使用 `@SuperAdminOnly()`）。
- 共享目录按角色功能权限放行全部记录；需按人或部门隔离的业务必须接入 [src/modules/identity/data-scope.service.ts](../../src/modules/identity/data-scope.service.ts)：
  - `created_by_user_id`、`department_id` 必须由当前登录会话写入，**禁止客户端自行指定归属**；
  - 将 `resolveDataScope` 返回的可见创建者条件同时应用于**列表、总数、详情、更新与删除**查询（`userIds === undefined` 表示全部，空数组表示无人可见）；
  - 越界访问单条记录统一返回 `404 RECORD_NOT_FOUND`，不得改动原记录或泄露其存在性。

## 会话、写入与 AI 安全

- 后台轮询、系统监控与 SSE 事件流接口必须标注 `@SkipSessionActivity()`（[src/common/auth-decorators.ts](../../src/common/auth-decorators.ts)），确保空闲过期只反映用户主动活动。
- 敏感写入按业务需要校验限流、数据范围与并发更新（`findByIdForUpdate`）；需要原子性的业务变更与审计日志必须在同一数据库事务内完成；涉及写入回执/幂等时复用 [src/common/complete-write.ts](../../src/common/complete-write.ts)。
- AI 扩展（`APP_EXTENSIONS` 含 `ai`）必须遵循服务端密钥隔离（仅允许 HTTPS 或本机回环 HTTP）、按当前账号隔离会话历史（含超管），且服务端网关绝不代替用户直接提交业务写入。

## 验证方式

- 开发库迁移验证：`pnpm migration:show` / `pnpm migration:run` / `pnpm migration:revert`（仅限可丢弃开发库）
- 权限与数据范围验收：用不同部门/角色账号分别验证 401、403、越界 `404 RECORD_NOT_FOUND` 及列表总数一致性。
