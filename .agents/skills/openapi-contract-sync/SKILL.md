---
name: openapi-contract-sync
description: >-
  Exports and verifies the OpenAPI snapshot after HTTP route, method, or DTO
  changes in gnester-lite, checks DTO field parity, and validates strict route
  contracts against companion gvueter and gvueter-lite frontends. Use whenever
  changing controllers, HTTP paths, status codes, Zod schemas, or Swagger DTOs.
---

# OpenAPI 契约导出与前后端同步

## Prerequisites

- 已完成控制器、`*.schemas.ts` 与 Swagger `*.dto.ts` 的同步修改，并通过 `pnpm typecheck`。
- 如需联动检查前端，确认同级目录存在 `../gvueter` 和/或 `../gvueter-lite`。

## Steps

1. **导出最新 OpenAPI 快照**：
   ```sh
   pnpm run openapi:export
   ```
2. **逐项审阅快照差异**：检查 [openapi.json](../../../openapi.json) 变更，确认无意外删除接口、改错路径、漏标必填项或破坏性字段类型改动：
   ```sh
   git diff openapi.json
   ```
3. **运行后端离线快照校验**：
   ```sh
   pnpm run openapi:check
   ```
4. **运行配套前端严格契约检查**：
   ```sh
   (cd ../gvueter && node scripts/check-api-contract.mjs --strict)
   (cd ../gvueter-lite && node scripts/check-api-contract.mjs --strict)
   ```
5. **显式核对 DTO 字段级一致性**：`check-api-contract.mjs --strict` **主要校验 HTTP 方法与路径**，无法自动证明所有请求/响应字段类型一致。只要改了入参或响应字段，必须同时核对受影响前端的 `src/api/<domain>/contracts.ts`（Zod）、页面消费处及 Mock 数据。
6. **遵守跨仓合入顺序**：联动变更先合入 `gnester-lite/master` 并等后端 CI（含 `openapi:check`）通过，再合入 `gvueter/main` / `gvueter-lite/main`。

## Verification Gate

- `pnpm run openapi:check` 退出码为 0。
- 配套前端 `check-api-contract.mjs --strict` 零报错，且变动字段已在前端 Zod 契约与测试中核对一致。

## Common Pitfalls

- 只改了 `*.schemas.ts` 忘了改同模块的 `*.dto.ts`，导致导出的 `openapi.json` 仍是旧字段。
- 误以为 `--strict` 通过就代表字段完全兼容，遗漏响应字段重命名或可空性变更导致前端 Zod 运行时解析失败。
