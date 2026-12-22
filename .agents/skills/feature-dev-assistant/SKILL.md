---
name: feature-dev-assistant
description: >-
  Orchestrates backend feature development, daily incremental edits, and read-only
  reviews in gnester-lite. Selects the right working mode, checks existing shared
  capabilities before coding, routes to specialized skills, and runs a final DoD
  delivery audit. Use for any non-trivial backend feature, API change, bug fix,
  or code review in gnester-lite.
---

# Gnester Lite 开发小助手

## 1. 先选模式（严禁杀鸡用牛刀）

| 模式              | 触发示例                                    | 行为                                                                                                                           |
| ----------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **分析/审查模式** | `/plan`、review、先分析、评估方案           | 只读核查代码与契约，列出事实依据、影响范围和风险，**不修改任何文件**                                                           |
| **日常增量模式**  | 改字段、加筛选、修 Bug、补单测、改单个接口  | 直接定位相关模块 → 按 [feature-delivery.md](../../rules/feature-delivery.md) 检查联动项 → 实施并验证；**不输出冗长阶段进度表** |
| **完整开发模式**  | 新增完整业务模块、端到端功能或跨表/权限改造 | 按 [references/pipeline.md](references/pipeline.md) 分阶段推进，按实际任务裁剪不适用阶段                                       |

## 2. 先读后写（防重复造轮子）

动手写代码前必须完成两件事：

1. 查阅 [references/capabilities.md](references/capabilities.md)，确认校验、错误码、分页、权限、数据范围、幂等回执等已有公共能力，**严禁重复封装已有基础设施**。
2. 按改动范围阅读对应 `.agents/rules/` 文件，涉及专项流程时切换到对应 Skill：
   - 新增 CRUD 模块：[new-business-module](../new-business-module/SKILL.md)
   - 表结构与迁移：[database-migration](../database-migration/SKILL.md)
   - HTTP 接口与 OpenAPI 同步：[openapi-contract-sync](../openapi-contract-sync/SKILL.md)

## 3. 确认门边界

- **直接执行**：查阅源码、复用公共能力、补齐 Schema/DTO/单测、导出并核对 OpenAPI、运行 `pnpm check` 与单测。
- **先确认再写入**：需求存在关键歧义、破坏性数据库结构变更、破坏性公共 API 变更、认证/权限/数据范围策略变更、大范围跨模块重构。
- **单独明确确认**：对生产数据库执行迁移或数据写入操作。

## 4. 结束前反向自查（DoD）

收尾前对照实际改动范围逐项核对，**做了左列却漏了右列，先补齐再回复**（区分“已完成 / 不适用 / 未验证 / 受阻”）：

- [ ] **代码与边界**：无 `any`、无悬空 Promise、无 `console.log`；符合 `scripts/check-boundaries.mjs`
- [ ] **实体与迁移**：新实体已登记 `src/database/database.config.ts`；表变更具备可正反执行迁移
- [ ] **校验与错误**：请求走 `*.schemas.ts` + `schemaPipe`；`AppError` 错误码均登记在 `ERROR_CODES`
- [ ] **权限与安全**：已登记 `APP_SUBJECTS`/`PERMISSION_CATALOG`/`@RequirePermission`；行级资源接入 `DataScopeService`；敏感写操作兼顾并发与审计
- [ ] **契约与测试**：HTTP 变更已更新 `openapi.json` 并通过 `pnpm run openapi:check`；单测/E2E 覆盖核心正常与异常分支
- [ ] **本地门禁**：已运行 `pnpm check` 与受影响测试，并如实报告已跑与未跑项
