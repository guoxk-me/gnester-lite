---
description: Rules for NestJS module registration, APP_EXTENSIONS boundaries, data modules, configuration, and pnpm catalog governance in gnester-lite.
---

# 架构与模块边界

## 必须遵守

- **模块注册**：固定业务模块注册在 [src/app.module.ts](../../src/app.module.ts) 的 `imports`；可选业务模块在 [src/config/extensions.config.ts](../../src/config/extensions.config.ts) 与 `extensionModules` 显式登记，并同时核对 `APP_EXTENSIONS=none` 与 `APP_EXTENSIONS=all` 两种装配。
- **简单 CRUD 与跨域编排**：简单 CRUD 参考 [examples/projects](../../examples/projects)，在本模块使用 `TypeOrmModule.forFeature` 与 `@InjectRepository`；跨域写入与多领域协同统一放在 `src/modules/identity/` 编排。
- **数据模块拆分**：控制器只注入本业务需要的服务；多个模块或独立 CLI 命令共享持久化时，拆出不加载控制器、守卫或 Worker 的 `*-data.module.ts`。
- **配置校验与冻结**：入口通过 [src/config/configuration.ts](../../src/config/configuration.ts) 的 `readConfiguration` 校验并冻结配置；业务模块通过注入读取。可提交默认值放 [config/default.yaml](../../config/default.yaml)，密钥仅由环境变量注入。
- **依赖治理**：所有直接依赖版本维护在 [pnpm-workspace.yaml](../../pnpm-workspace.yaml) 默认 `catalog`，[package.json](../../package.json) 仅使用 `catalog:` 引用；通过项目声明的 pnpm 版本（`12.25.1`）更新锁文件。

## 禁止事项

- 数据服务只访问所属模块的实体并通过 service 与 types 暴露能力，**禁止反向依赖控制器或编排服务**。
- 禁止绕过 [scripts/check-boundaries.mjs](../../scripts/check-boundaries.mjs) 声明的公开文件直接跨模块导入内部实现，禁止扩大宽泛通配白名单。
- 禁止把 [examples/projects](../../examples/projects) 接入默认应用运行时或正式迁移。
- 禁止关闭 `catalogMode: strict` 或手工编辑 `pnpm-lock.yaml`。

## 验证方式

- 调整模块、实体、配置或跨目录依赖后运行：`pnpm run check:boundaries`
- 关联文档：[docs/development.md](../../docs/development.md) · [docs/reference.md](../../docs/reference.md)
