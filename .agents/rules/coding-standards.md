---
description: Core coding standards for readable, maintainable NestJS TypeScript code in gnester-lite.
---

# 编码规范（可读易改、高内聚低耦合）

## 核心原则

- **可读易改优先**：代码首先写给下一次维护的人读。单次使用的简单逻辑直接书写，不为简单字段拷贝、单行判断或假设中的未来需求制造多层抽象。
- **高内聚、低耦合**：每个模块只维护自身领域的数据与规则；公共工具必须有清晰职责边界和真实复用场景，避免堆砌无语义的通用 helper。
- **严格收敛修改范围**：只改当前任务所需代码；禁止顺手重构无关文件、全仓重排格式或未经需要随意新增第三方依赖。

## 命名与结构

- 文件采用 `kebab-case`（如 `projects.service.ts`、`create-projects.ts`）；类与类型采用 `PascalCase`（接口不加 `I` 前缀）；变量与方法 `camelCase`；常量 `UPPER_SNAKE_CASE`。
- 布尔值用 `is`/`has`/`can`/`should` 等语义前缀；数组与集合使用复数名；Service 方法表达清晰业务动作（如 `findByIdForUpdate`、`createProject`）。
- 函数保持单一职责，优先使用**提前返回（early return）**压平嵌套，避免深层 `if/else` 与无意义的转发包装函数。

## TypeScript 与异步安全

- 严格遵守 Oxlint `--type-aware` 约束：禁止显式 `any`，禁止悬空 Promise（`no-floating-promises`），优先通过 Zod Schema 推导输入类型而非重复手写同构类型。
- 避免用 `as` 强行断言绕过类型检查；解析未知数据必须走 Zod 或显式类型守卫。
- Native ESM 相对导入遵循仓库既有 `.js` 扩展名约定。
- 生产代码禁止使用 `console.log`，统一使用 NestJS / Pino 日志能力，且绝不在日志中打印密码、Cookie、令牌或模型密钥。

## 注释与清理

- 注释只解释**为什么（业务约束、并发原因、兼容性考量）**，不复述代码字面逻辑。
- 删除或重命名字段、接口、实体时，同步清理废弃导入、旧 DTO、无效权限常量与残留测试，不留死代码。
