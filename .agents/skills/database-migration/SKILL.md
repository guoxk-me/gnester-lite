---
name: database-migration
description: >-
  Guides safe TypeORM entity changes and reversible PostgreSQL migration
  generation, SQL review, and dev-database up/down verification in gnester-lite.
  Use when creating tables, adding or modifying entity columns/indexes/constraints,
  or running database migrations.
---

# 数据库实体变更与可逆迁移

## Prerequisites

- 确认所有新增或修改的实体已显式登记在 [src/database/database.config.ts](../../../src/database/database.config.ts) 与 [scripts/check-boundaries.mjs](../../../scripts/check-boundaries.mjs)。
- 确认本地开发数据库（Docker PostgreSQL 18）属于**可丢弃的开发库**，绝不在共享库或生产库试跑回退。

## Steps

1. **先同步旧迁移**：在修改实体前，将本地隔离开发库升级到当前最新迁移，避免生成的差异混入历史变更：
   ```sh
   pnpm migration:show
   pnpm migration:run
   ```
2. **修改实体并生成迁移**：注意 `migration:generate` **必须传入迁移文件路径**：
   ```sh
   pnpm migration:generate src/database/migrations/<DescriptivePascalName>
   ```
3. **逐行审阅生成的 SQL**：
   - 核实 `up` 仅包含预期变更，无无关删表、重建列或意外外键/索引改动；
   - 核实 `down` 能干净撤销本次 `up` 变更；
   - **已发布的迁移禁止原地修改**，必须追加新迁移；
   - **新增非空列**时，先规划并写入历史数据回填逻辑（先加可空列 → 回填 → 设为 `NOT NULL`）。
4. **在可丢弃开发库验证正反执行**（确认目标迁移是最后一条且测试数据可丢弃）：
   ```sh
   pnpm migration:show
   pnpm migration:run
   pnpm migration:show
   pnpm migration:revert
   pnpm migration:show
   pnpm migration:run
   ```
5. **生产迁移确认门**：涉及生产环境执行 `migration:run` 或任何数据订正前，必须停止并取得用户明确确认（详参 [docs/deployment.md](../../../docs/deployment.md)）。

## Verification Gate

- `pnpm check` 通过（确保迁移文件与实体符合 TypeScript、Oxlint、Prettier 与边界规则）。
- 开发库 `migration:run → migration:revert → migration:run` 全部成功且状态清晰。
- 如本地 PostgreSQL 测试库可用，运行 `pnpm test:integration` 验证真实数据库行为。

## Common Pitfalls

- 遗漏 `migration:generate` 的输出文件路径参数导致命令报错或文件落错位置。
- 回退删列会直接丢弃该列数据，切勿在含重要数据的数据库上盲目执行 `migration:revert`。
- 实体未加入 `databaseSchema().entities` 导致 `migration:generate` 检测不到变更。
