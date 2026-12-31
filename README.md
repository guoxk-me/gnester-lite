# Gnester Lite

<img src="docs/brand/logo.svg" width="64" height="64" alt="" />

中文 · [English](README.en.md) · [使用模板](https://github.com/guoxk-me/gnester-lite/generate) · [配套前端](https://github.com/guoxk-me/gvueter-lite) · [前端演示（模拟数据）](https://gvueter-lite-mock.vercel.app)

轻量级 NestJS 后端模板。基于 [Nest TypeScript Starter](https://github.com/nestjs/typescript-starter)，使用严格 TypeScript、原生 ESM、TypeORM 和 PostgreSQL。自带 Cookie 会话、角色权限、数据范围与审计日志，可独立开发，也可以搭配 Gvueter Lite。

## 本地启动

准备 Node.js 24.22.0 至 24.x、pnpm 12.25.1 和 Docker Compose。已有本地 PostgreSQL 18 时，填写 `.env` 的 `DATABASE_*` 并跳过 `db:up`。首次运行前确认数据库指向开发库。

```sh
pnpm install --frozen-lockfile
test -f .env || cp .env.example .env
pnpm db:up
pnpm migration:run
pnpm admin:init
pnpm start:dev
```

- 查看[就绪状态](http://127.0.0.1:3000/health/ready)，返回 `{"status":"ok"}` 表示应用已连上数据库。开发环境提供 [Swagger](http://127.0.0.1:3000/docs) 和 [OpenAPI JSON](http://127.0.0.1:3000/docs-json)。
- `admin:init` 首次创建 `admin`，临时密码仅显示一次。通过同源前端登录并修改密码。遗失密码时在受控终端运行 `pnpm admin:recover admin`，该账号的已有会话会失效。
- 后续开发只需 `pnpm db:up` 和 `pnpm start:dev`。拉到新迁移时，启动应用前先核对并执行迁移。`pnpm db:stop` 保留数据库卷。

## 选择扩展

默认启用常规扩展。完整版 Gvueter 的 [AI 助手](docs/reference.md#ai-助手) 需要显式设置 `APP_EXTENSIONS=all,ai` 和 `AI_API_KEY`。搭配 Lite 前端可用 `APP_EXTENSIONS=none pnpm start:dev` 启动核心功能。需要字典和定时任务时用 `APP_EXTENSIONS=dicts,jobs pnpm start:dev`。参阅[扩展清单](docs/reference.md#选择扩展)。

## 第一个业务模块

后端独立提供两个命令。初始化适用于新项目，建议在复制 `.env` 和创建数据库卷前执行。以下命令只预览，加 `--apply` 才写入文件。

```sh
pnpm init:project -- --name my-admin --db-name my_admin --port 3100
pnpm gen:module -- --name projects --subject Project --label 项目管理
```

[项目示例](examples/projects) 包含分页搜索、详情、新增、部分更新、删除和可回退迁移。示例默认不注册。生成后需要审阅迁移、授予角色权限并更新契约，详见[从零接入业务模块](docs/development.md)。

## 验证与文档

`pnpm check` 运行静态检查。`pnpm verify:all` 还会构建、测试生成器，并运行单测、HTTP 和隔离 PostgreSQL 测试。`pnpm openapi:check` 校验[契约快照](openapi.json)。

- [开发教程](docs/development.md) · [配置、扩展与 API 参考](docs/reference.md) · [部署、备份与恢复](docs/deployment.md)
- [贡献指南](CONTRIBUTING.md) · [变更记录](CHANGELOG.md) · [行为准则](CODE_OF_CONDUCT.md) · [安全上报](SECURITY.md) · [MIT 许可证](LICENSE)
