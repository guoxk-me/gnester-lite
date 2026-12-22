---
description: Rules for Zod request validation, error codes, Swagger DTOs, and OpenAPI contract synchronization in gnester-lite.
---

# 接口契约、校验与错误响应

## 必须遵守

- **Zod 请求校验**：所有请求规则在所属模块的 `*.schemas.ts` 用 Zod 声明，通过 [src/common/schema-validation.pipe.ts](../../src/common/schema-validation.pipe.ts) 的 `schemaPipe` 校验。
- **复用公共字段与解析器**：优先复用 [src/common/request-fields.ts](../../src/common/request-fields.ts) 的通用字段、[src/common/request-parsers.ts](../../src/common/request-parsers.ts) 的解析规则、[src/common/pagination.ts](../../src/common/pagination.ts) 及 [src/common/parse-uuid-param.pipe.ts](../../src/common/parse-uuid-param.pipe.ts)，保留各接口既有的分页默认值与上限。
- **创建与部分更新语义**：创建接口按 Schema 应用默认值；PATCH 更新拒绝空对象 `{}` 与未声明字段，仅写入客户端显式提交的可编辑字段。注意角色更新的既有约定：省略 `permissions` 保留原授权，传入 `[]` 清空授权，`null` 返回 400。
- **统一错误码与字段错误**：校验管道通过 `FieldValidator` 收集 `fieldErrors`，以 HTTP 400 + `ERROR_CODES.VALIDATION_FAILED` 返回，保留已有字段错误提示。所有 `AppError` 的错误码均须先登记在 [src/common/error-codes.ts](../../src/common/error-codes.ts) 并通过 `ERROR_CODES` 引用。
- **Swagger 与 OpenAPI 快照**：Swagger DTO（`*.dto.ts`）与控制器放在同一模块，准确标注必填项、可选项与默认值。路由、方法或 DTO 变更后必须运行 `pnpm run openapi:export`，审阅 [openapi.json](../../openapi.json) 差异，再运行 `pnpm run openapi:check`。

## 禁止事项

- 禁止在控制器或服务中硬编码未登记到 `ERROR_CODES` 的错误码字符串。
- 禁止只改 `*.schemas.ts` 而不更新对应的 `*.dto.ts` 与 `openapi.json`。
- 禁止仅凭前端 `check-api-contract.mjs --strict` 通过就断定 DTO 字段完全一致——该脚本主要校验 HTTP 方法与路径，字段级变动须另行核对前端 Zod 契约与测试。

## 验证方式

- 契约同步：`pnpm run openapi:export && pnpm run openapi:check`
- 配套前端核对：在同级 `../gvueter` 或 `../gvueter-lite` 执行 `pnpm run check:contract -- --strict`，并同步核对对应 `src/api/<domain>/contracts.ts`。
