---
name: new-business-module
description: >-
  Guides creating a new NestJS CRUD business module in gnester-lite using pnpm
  gen:module (preview by default, --apply to write) or manual 4-point wiring with
  optional DataScopeService and RBAC permissions. Use when adding a new domain
  module, resource API, or database-backed feature.
---

# 新增业务模块（Gnester Lite）

## Prerequisites

- 确定模块短横线名（`--name`，如 `release-notes`）、单数 PascalCase 实体/权限主体（`--subject`，如 `ReleaseNote`）和显示名（`--label`）。
- **避免与前端联合生成冲突**：同一模块只选择一种生成方式——若需要联动配套前端生成页面与数据范围，改在 `../gvueter` 或 `../gvueter-lite` 执行 `pnpm run gen:module -- ... --with-backend --apply-backend-wiring`；仅开发后端时使用本仓命令。

## Steps

### 方式 A：使用内置生成器（推荐）

1. 先运行**预览模式**（后端生成器默认只预览，不写文件），确认文件清单与命名无冲突：
   ```sh
   pnpm gen:module -- --name <kebab-name> --subject <PascalSubject> --label <中文名>
   ```
2. 核对无误后加 `--apply` 写入仓库：
   ```sh
   pnpm gen:module -- --name <kebab-name> --subject <PascalSubject> --label <中文名> --apply
   ```
3. 在 `src/modules/<kebab-name>/` 完善业务字段、Zod Schema（`*.schemas.ts`）、Swagger DTO（`*.dto.ts`）、Service 查询与建表迁移，并补充 `*.schemas.spec.ts` 用例。

### 方式 B：手工新增或深度定制时核对 4 处登记

参照 [examples/projects](../../../examples/projects) 结构，逐项确认以下 4 处完整登记：

1. **模块注册**：固定模块导入 [src/app.module.ts](../../../src/app.module.ts)；若为可选扩展，移出固定导入并在 [src/config/extensions.config.ts](../../../src/config/extensions.config.ts) 与 `extensionModules` 登记。
2. **实体注册**：将实体加入 [src/database/database.config.ts](../../../src/database/database.config.ts) 的 `entities`。
3. **边界注册**：在 [scripts/check-boundaries.mjs](../../../scripts/check-boundaries.mjs) 登记 `moduleNames` 与 `registeredEntities` 精确路径。
4. **权限注册**：在 [src/modules/access/access.types.ts](../../../src/modules/access/access.types.ts) 登记 `APP_SUBJECTS` 与 `PERMISSION_CATALOG`，控制器标注 `@RequirePermission`。

### 可选：接入行级数据范围

- 按人或部门隔离数据时，由登录会话写入 `created_by_user_id` 和 `department_id`（禁止客户端传入），在列表、总数、详情、更新、删除查询中统一调用 `DataScopeService.resolveDataScope`，越界单条返回 `404 RECORD_NOT_FOUND`。

## Verification Gate

1. `pnpm check`（确认类型、Oxlint、Prettier 与 `check:boundaries` 全过）。
2. `pnpm test`（覆盖新模块的 Schema/Service 单测）。
3. `pnpm run openapi:export && pnpm run openapi:check`（同步接口快照）。
4. 审阅生成的建表迁移，并在可丢弃开发库执行 [database-migration](../database-migration/SKILL.md) 验证可逆性。

## Common Pitfalls

- 忘记加 `--apply` 以为已经落盘，或与前端 `--with-backend` 重复生成同一模块。
- 主体名与既有 DTO/模块冲突（例如 `Profile` 会撞 `UpdateProfileDto`、`type-orm` 会撞 `TypeOrmModule`），生成器会拒绝，换用更明确业务名称。
- 修改实体后漏登记 `database.config.ts` 或 `check-boundaries.mjs` 导致 CLI 迁移找不到实体或边界检查失败。
