<div align="center">

<h1>Gnester Lite</h1>

带有会话、数据权限和审计日志的 NestJS 参考后端。

[中文](README.md) · [English](README.en.md)

![CI](https://github.com/guoxk-me/gnester-lite/actions/workflows/ci.yml/badge.svg) ![MIT](https://img.shields.io/badge/license-MIT-2563eb) ![Node 24](https://img.shields.io/badge/Node-24-417e38) ![TypeScript](https://img.shields.io/badge/TypeScript-3178c6) ![NestJS-12](https://img.shields.io/badge/NestJS-12-475569) ![PostgreSQL-18](https://img.shields.io/badge/PostgreSQL-18-475569) ![Live_demo-MSW](https://img.shields.io/badge/Live_demo-MSW-475569)

[在线演示](https://gvueter-lite-mock.vercel.app) · [使用模板](https://github.com/guoxk-me/gnester-lite/generate) · [Gvueter Lite](https://github.com/guoxk-me/gvueter-lite) · [OpenAPI](openapi.json) · [生产部署](docs/deployment.md) · [变更记录](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md) · [安全上报](SECURITY.md)

</div>

基于 [Nest 官方 TypeScript Starter](https://github.com/nestjs/typescript-starter) 的最小参考后端，配合独立的 [Gvueter Lite](https://github.com/guoxk-me/gvueter-lite) 前端组成完整的 Admin 全栈模板。

技术栈：NestJS 12、原生 ESM、Express、TypeORM、PostgreSQL 18、严格 TypeScript、Vitest、Oxlint、Prettier。已内置完整的 Cookie 会话鉴权、同源 CSRF、`X-Auth-Context` 一致性校验、首次强制改密、RBAC 用户/角色管理、个人/全局在线会话管理及操作审计日志。

## v1.0 导航

[生产部署与备份](docs/deployment.md) · [OpenAPI 快照](openapi.json) · [前端二开手册](https://github.com/guoxk-me/gvueter-lite/blob/main/docs/guides/getting-started.md) · [Mock 演示](https://gvueter-lite-mock.vercel.app/) · [版本记录](CHANGELOG.md) · [MIT 协议](LICENSE)

```mermaid
flowchart LR
    Browser[浏览器] --> Edge[Caddy 或 Nginx · HTTPS]
    Edge --> Web[Vue 静态页面]
    Edge --> API[NestJS 同源 API]
    API --> DB[(PostgreSQL)]
    API --> Files[本地卷或 S3]
```

## 本地运行

使用 Node 24.22.0–24.x、pnpm 12.25.1 和 Docker。

```sh
pnpm install --frozen-lockfile
cp .env.example .env
pnpm db:up
pnpm migration:run
pnpm admin:init        # 首次初始化超级管理员，终端打印一次性临时密码
pnpm start:dev
```

HTTP 默认 `127.0.0.1:3000`（如需避开端口冲突可设 `PORT=3100 pnpm start:dev`），数据库默认 `127.0.0.1:15432`。若遗忘超管密码可运行 `pnpm admin:recover` 生成新的临时密码。

## 已实现 API 概览

- **鉴权与个人安全**：`GET /api/auth/session`、`POST /api/auth/login`、`POST /api/auth/logout`、`POST /api/auth/change-password`、`PATCH /api/auth/profile`、`GET /api/auth/sessions`、`DELETE /api/auth/sessions/:id`、`DELETE /api/auth/sessions/others`、`DELETE /api/auth/sessions`
- 已登录用户解锁屏幕时，通过 `POST /api/auth/verify-password` 核验当前密码。验证成功会延长空闲期限，最晚至本次登录的绝对到期时间。验密与登录共用限流额度和账号的 15 分钟失败计数。成功登录、成功验密或管理员解锁会重置该计数。验密失败触及阈值时返回 `429 LOGIN_RETRY_LATER` 并撤销当前会话。此前已锁定的账号会直接收到 429。验密结果以 `auth.unlock_screen` 写入审计。
- **系统管理（`@SuperAdminOnly()`）**：
  - 定时任务通过 `GET /api/jobs` 列出，`PATCH /api/jobs/:id` 更新配置，`POST /api/jobs/:id/run` 手动触发，`GET /api/jobs/:id/runs` 查询历史。内置清理过期会话、幂等回执、旧审计日志和任务历史四项任务，审计清理默认关闭。PostgreSQL 会话级 advisory lock 防止同一任务并发执行。
  - `SCHEDULER_ENABLED` 控制自动调度，`SCHEDULER_POLL_INTERVAL_MS` 默认 30000，接受 5000–300000 毫秒。已有外部 cron 时先关闭内置调度，移除重复计划后再启用。
  - 用户管理：`GET/POST /api/users`、`GET/PATCH/DELETE /api/users/:id`、`POST /api/users/:id/reset-password`
  - 角色管理：`GET /api/roles/permissions`、`GET/POST /api/roles`、`GET/PATCH/DELETE /api/roles/:id`
  - 在线会话：`GET /api/sessions`、`DELETE /api/sessions/:id`
  - 系统监控通过 `GET /api/system/monitor` 返回当前进程、内存、CPU、PostgreSQL、存储及业务表统计。自动刷新保留原会话空闲期限。同一进程共享 3 秒监控快照。审计表的 PostgreSQL 行数估计达到 10,000 后显示估算值。活跃连接数仅统计当前数据库角色可见的活动，具有 `pg_read_all_stats` 权限的角色可查看其他角色的活动。
- **审计日志**：持有 `read:AuditLog` 可查询 `GET /api/audit-logs` 或调用 `GET /api/audit-logs/export`。CSV 使用相同的筛选条件和数据范围，最多返回 5,000 行。`X-Export-Truncated: true` 表示仍有匹配项。导出写入 `audit.exported` 审计记录。
- **登录安全**：审计读取权限允许访问 `GET /api/security/login-overview` 和 `GET /api/security/failed-logins`。超级管理员使用 `POST /api/security/login-locks/:id/unlock` 解锁，系统记录 `admin.login_unlocked`。
- **数据范围**：部署前运行角色数据范围迁移。现有角色默认全部数据，角色可选全部、本部门及子部门、本部门、本人和自定义部门。部门、审计、文件和公告接口会核验当前用户的数据范围。
- **系统参数**：`GET /api/settings/public` 返回登录前可用的站点品牌和有效上传策略 `upload`。具有 `manage:Setting` 权限的用户通过 `GET /api/settings` 读取站点、安全与上传策略。编辑时使用 `PATCH /api/settings` 只提交改动字段，例如 `{"site":{"footerText":"运营中心"}}`。服务端合并不同字段的并发修改，同一字段以最后一次保存为准。旧客户端仍可通过 `PUT /api/settings` 保存完整配置。上述请求可加 `?include=watermark` 获取 `watermarkEnabled` 和 `watermarkText`。旧客户端保存其他设置时，服务端保留已配置的水印。旧站点默认关闭水印。部署时先运行迁移。安全分组里的临时密码规则保持只读。
- **仪表盘**：`GET /api/dashboard/overview?days=7|30` 按 UTC 日期汇总。同时具有审计读取权限和全部数据范围的账号获取全局统计，其余账号获取个人统计。
- **批量导入**：`POST /api/users/import` 仅超级管理员可用，`POST /api/dicts/types/:typeId/items/import` 需要 `manage:Dict`。每次 1–500 行。响应列出成功数、失败数及错误行，用户导入在本次响应中返回临时密码。
- **探针**：`GET /health/live`、`GET /health/ready`

### 资源管理与异步导出

升级前在目标库核对 `pnpm migration:show`，应用 `1765000000000-ResourceTasks` 后再启动新版服务。迁移通过视图统计用户头像和站点 Logo 中的 `/api/files/{id}/content` 引用，并用触发器协调引用写入和删除。其他业务引用需单独接入。回滚该迁移会移除视图、触发器以及任务表中的历史和结果，保留原文件。

`GET /api/files/summary` 返回当前数据范围内的统计，`GET /api/files/:id/references` 返回引用来源。持有文件管理权限的用户可通过 `POST /api/tasks/resource-export` 导出资源元数据，每人同时最多一个任务，每次最多 10,000 条。`GET /api/tasks` 展示本人最近 50 个任务。下载 JSON 时再次核验数据范围，终态任务及结果在七天后清理。异步导出与 `/api/jobs` 的定时调度配置分开管理。

## Docker 全栈一键部署

与同级目录的 `../gvueter-lite` 配合，通过 [compose.prod.yaml](compose.prod.yaml) 一键启动 PostgreSQL + 后端 + 前端 Nginx（默认暴露 `http://127.0.0.1:8080`，Nginx 自动将 `/api/` 同源反代至 `backend:3000` 并保留 `Host` 头以通过 CSRF 校验）：

```sh
# 1. 构建并启动三层服务
docker compose -f compose.prod.yaml up -d --build

# 2. 执行数据库迁移并初始化超管账号（首次部署）
docker compose -f compose.prod.yaml run --rm backend node node_modules/typeorm/cli.js migration:run -d dist/database/data-source.js
docker compose -f compose.prod.yaml run --rm backend node dist/commands/admin-init.js
```

## 反代、存储与实时通知

- Compose 仅发布前端端口。后端在此拓扑使用 `TRUST_PROXY=1` 读取 Nginx 转发的客户端 IP。直接暴露后端时使用默认的 `false`。生产默认 `COOKIE_SECURE=true`，内网纯 HTTP 联调需显式设为 `false`。
- 写接口使用单进程内存限流。默认每个客户端 IP 在 60 秒内可登录 20 次、上传 30 次、执行其他写操作 120 次。环境变量为 `RATE_LIMIT_ENABLED`、`RATE_LIMIT_WINDOW_MS`、`RATE_LIMIT_LOGIN_MAX`、`RATE_LIMIT_UPLOAD_MAX` 和 `RATE_LIMIT_WRITE_MAX`。触发限制返回 429 和 `Retry-After`。
- 收到停机信号会关闭通知流、HTTP 服务和日志；超过 `SHUTDOWN_TIMEOUT_MS`（默认 10,000）记录 `shutdown_timeout` 并以退出码 1 结束。
- 本地文件默认存于 Compose 命名卷 `uploads-prod-data`，挂载到 `/app/uploads`。已有部署首次切换前需将旧容器内的文件复制到该卷。应用约束由 `STORAGE_MAX_FILE_SIZE_MB` 及后台上传策略共同决定。Nginx 默认允许 12 MiB 上传请求，提高应用上限时应同步调整代理上限。
- 新上传使用 `STORAGE_DRIVER=local` 或 `s3`。S3 需要 `STORAGE_S3_BUCKET`、`STORAGE_S3_REGION` 和仅由环境注入的 `STORAGE_S3_ACCESS_KEY_ID`、`STORAGE_S3_SECRET_ACCESS_KEY`。MinIO 可设置 `STORAGE_S3_ENDPOINT` 与 `STORAGE_S3_FORCE_PATH_STYLE=true`。读写历史对象按文件记录里的驱动查找，切换新文件的存储位置后须保留原卷或原桶的访问配置。
- `GET /api/notifications/stream?authContext=…` 以当前会话 Cookie 建立 SSE，发送 `unread_updated` 事件。25 秒心跳检查会话有效性，会话空闲期保持原值。事件分发在当前后端进程内工作。

## 维护清理

```sh
pnpm run maintenance:cleanup --dry-run
pnpm run maintenance:cleanup --sessions-days=7 --writes-days=7 --audit-days=90
```

默认清理已失效超过 7 天的会话、已创建超过 7 天的写入回执。审计默认保留，显式指定正数 `--audit-days` 才清理。输出 JSON 包含各表行数；`--dry-run` 仅计数。执行前运行数据库迁移，旧回执从迁移当天起计算保留期。回执过期后重新提交同一操作标识，会按新写入处理。

## 目录职责

`src/modules/jobs/` 管理任务与历史。迁移 [1764850000000-CreateScheduledJobsTables.ts](src/database/migrations/1764850000000-CreateScheduledJobsTables.ts) 建立两张表并初始化四项内置任务。

```text
config/default.yaml          单份非敏感配置内容
src/
  main.ts                    HTTP 启动、配置读取、信号与日志关闭
  app.module.ts              根模块装配，消费已校验快照
  commands/                  运维 CLI（admin-init / admin-recover）
  common/                    中立跨模块契约（AppError、密码、Token、鉴权装饰器）
  config/configuration.ts    配置加载、显式覆盖、校验、类型
  database/
    database.config.ts       纯选项装配及显式实体登记
    database.module.ts       Nest 连接生命周期
    data-source.ts           独立迁移 CLI 入口
    migrations/              TypeORM 迁移脚本（Identity + AuditLogs）
  logging/                   Pino 配置、日志保护、请求关联及安全错误响应
  health/                    最小存活／就绪探针
  modules/
    identity/                登录、会话校验守卫、用户/角色/会话/审计控制器与编排服务
    users/                   用户实体与仓储服务
    sessions/                会话实体与生命周期服务
    access/                  角色实体、权限目录与 RBAC 判断
    audit/                   审计日志实体与读写服务
test/
  integration/               真实数据库、迁移、鉴权/RBAC/审计和 ESM 启停验收
  e2e/                       使用数据库替身的轻量 HTTP 验收
  fixtures/                  显式测试配置与迁移验证实体
scripts/                     边界检查、隔离测试和生产启动入口
.github/workflows/ci.yml     GitHub Actions CI（verify + 真库 integration）
```

> 模块依赖边界：`identity → users / sessions / access / audit`，叶模块互不依赖、不反向依赖 `identity`，由 `pnpm check:boundaries` 强制校验。

## YAML 与环境变量

使用直接声明的 `yaml@2.9.1`。优先级为 **进程环境 > 开发环境的可选 .env > config/default.yaml**。唯一 YAML 必须存在；不支持多环境 YAML 叠加或 `${VAR}` 插值。

| env                               | YAML 路径                         | 约束                                                  |
| --------------------------------- | --------------------------------- | ----------------------------------------------------- |
| NODE_ENV                          | 不在 YAML 中                      | development（缺省）、production、test；先于 .env 决定 |
| HOST / PORT                       | http.host / http.port             | HTTP 入口必填；端口 1–65535                           |
| DATABASE_HOST / DATABASE_PORT     | database.host / database.port     | PostgreSQL 地址及端口                                 |
| DATABASE_NAME / DATABASE_USERNAME | database.name / database.username | 非空字符串                                            |
| DATABASE_PASSWORD                 | 禁止放进 YAML                     | 由 env 提供，不可空                                   |
| DATABASE_SSL                      | database.ssl                      | env 仅接受 true / false；启用时使用驱动的证书校验     |

生产不自动读取 `.env`；测试必须给加载器显式输入。`.env` 不能切换运行模式。配置读取不修改 `process.env`，Nest 的 ConfigService 不回退到未校验环境。HTTP 与迁移共用加载和选项装配；迁移不要求 HTTP 组，但仍拒绝已提供的非法 HTTP 配置。未知 YAML 字段、重复键、tag、alias、非法字段及空 env 覆盖都会失败，不能静默退回默认值。错误只给字段名，不打印配置内容。

通过 `ConfigService<HttpConfiguration, true>` 读取启动时的快照；暂不支持热更新。禁止业务文件直接读取 env 或导入 CLI DataSource 来建立连接。

### 生产交付

```sh
pnpm build
# 由部署环境注入 DATABASE_PASSWORD 等参数
pnpm start:prod
```

`start:prod` 明确设置生产模式。交付物须同时包含 `dist/`、`config/default.yaml`、生产依赖和 `package.json`；若用该脚本启动，还须包含 `scripts/start-production.mjs`。也可由部署环境设置 `NODE_ENV=production` 后运行 `node /absolute/bundle/dist/main.js`。

配置默认位置从模块文件推导，不依赖工作目录。构建不会替你复制根 YAML；只复制 dist 的交付物无法启动。实际验收会复制 dist 与 config 到独立目录，从其他工作目录启动。

### Compose 的边界

Compose 独立消费 env，不读取应用 YAML。`DATABASE_NAME`、`DATABASE_USERNAME`、`DATABASE_PASSWORD` 是必填共享参数；`DATABASE_PORT` 是宿主机映射端口（默认 15432），容器内固定 5432。开发应用在宿主机连接映射端口，生产 Compose 使用内部地址 `postgres:5432`。

Compose 项目为 `gnester-lite`，镜像为 `postgres:18.6-bookworm`，开发卷为 `gnester-lite_postgres-data`。修改初始化账号不会重写已有卷。`pnpm db:stop` 停止服务并保留卷。

## 模块依赖与维护

`identity → users / sessions / access`，只允许导入各模块明确公开的 `<module>.module.ts`、`<module>.service.ts`、`<module>.types.ts`。叶模块不互相依赖，不反向依赖 identity，类型导入也相同。直接公开文件导入，不引入 `public.ts`。

实体与 Repository 由业务模块拥有。仅 `database/database.config.ts` 可通过检查器中的**精确实体文件清单**登记元数据，系统参数实体也在此登记。业务使用 DI Repository/DataSource，不能导入最终 options 或 CLI 实例。跨模块事务将由 identity 协调，每个参与模块通过显式传入的同一 EntityManager 操作自身实体。

config/common 不依赖业务或数据库装配；logging/health 不读取业务私有数据。根装配可以组合具体模块。集中测试也没有任意访问业务私有文件的豁免。

新增能力的步骤：

1. 确定拥有者、公开能力和调用方向，先扩展现有职责；确有新职责时再建模块。
2. 小模块主要文件就近放置，只在真实分组需要时创建子目录；保持 Controller → Service → TypeORM。
3. 在 `scripts/check-boundaries.mjs` 登记模块公开文件与必要的精确例外，增加对应违规反例；不要豁免整个目录。
4. 有获准实施的实体后，再登记实体、生成并审阅迁移。标量 FK 元数据与数据库约束须一致。
5. 普通单元测试就近；真实事务、迁移、跨模块和 HTTP 验收放集中测试目录。执行快速检查及阶段要求的完整验收。

边界检查使用已有 TypeScript 解析器，覆盖直接／类型／动态导入、直接及先导入后导出的再导出、别名和路径变体、循环依赖；拒绝运行源码中的计算式动态导入。它负责文件依赖，不能证明运行时事务和授权正确，后续业务仍需行为测试。

前端仓库的 `gen:module` 支持 `--with-backend --with-data-scope`，可生成带创建者及部门归属的实体、迁移和控制器。列表与总数按可见创建者过滤，读写范围外的记录返回 `404 RECORD_NOT_FOUND`。双仓改动先推后端，后端 CI 通过后再推前端并检查 paired 工作流。

## 数据库迁移

API 与 CLI 共用纯函数 `configureDatabase()` 和显式实体清单。`synchronize=false`、`migrationsRun=false`，应用启动不变更表结构。

添加获准实施的业务实体后：

```sh
pnpm migration:generate src/database/migrations/DescribeBusinessChange
pnpm migration:show
pnpm migration:run
pnpm migration:revert
```

每个命令先构建，再由 TypeORM CLI 加载 `dist/database/data-source.js`。生产迁移必须显式设置 `NODE_ENV=production` 并注入目标配置。生成的 SQL 必须审阅；执行和回退针对明确目标。现有迁移覆盖身份、部门、字典、通知、文件、审计、系统设置和写入回执。

## 日志和健康检查

使用 Pino 10.4.0、nestjs-pino 5.3.1、pino-http 11.0.0；开发格式化使用 pino-pretty 13.2.0。日志写标准输出，配置初始化之前的失败使用同步 JSON 标准错误出口；由平台收集和保留，不在应用中维护日志文件或轮转。

配置来源仍为进程 env > 开发 .env > YAML。根 YAML 的 `logging: {}` 表示采用按模式计算的默认值：

| 配置           | env        | 默认与合法值                                                                |
| -------------- | ---------- | --------------------------------------------------------------------------- |
| logging.level  | LOG_LEVEL  | 开发 debug，生产／测试 info；trace、debug、info、warn、error、fatal、silent |
| logging.format | LOG_FORMAT | 开发 pretty，生产／测试 json；json、pretty                                  |

可在启动前调整，例如 `LOG_LEVEL=debug LOG_FORMAT=json pnpm start:dev`；非法值与空覆盖直接报错，没有远程调级接口。pretty 需要开发依赖；仅安装生产依赖时应使用 json，显式请求缺失的 pretty transport 会安全失败。`tslib` 是编译产物需要的生产依赖。

业务代码直接注入 PinoLogger，采用“结构化对象＋说明文字”的调用方式，例如后续用户模块可使用：

```ts
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

constructor(
  @InjectPinoLogger(UsersService.name)
  private readonly logger: PinoLogger,
) {}

this.logger.info(
  { event: 'account.disabled', userId },
  'Account disabled',
);
```

统一字段为 `timestamp`（ISO 时间）、`level`（字符串）、`service`、`environment`、`pid`、`context`、`event`、`message`；请求内日志自动携带 `requestId`，无需传 Request。项目启动前建立唯一日志根，Nest 适配器和 PinoLogger 共享它。日志 ALS 只用于诊断，不作为身份、权限或事务来源。单进程只启动一个根应用；CLI／测试若自行创建应用，应显式创建 LoggingRuntime 并传给 AppModule.register，结束时依次调用 app.close 与 logging.close。

请求日志在 body parser 之前建立上下文，每次由服务端生成 UUID，通过 `X-Request-Id` 返回，不信任外部传入值。每个请求只写一条 `http_request` 摘要，包含 method、路由模板、status、durationMs；未匹配路由只记 `<unmatched>`，异常中断记 499。普通完成摘要为 info，5xx／中断摘要为 warn；未预期的 5xx 异常由全局 filter 另写一条 error 诊断，摘要中不重复堆栈。常规 4xx 不自动记录堆栈；保留 Nest／Express 的合法状态，例如 413／415。

成功完成的 GET／HEAD 存活及就绪探针不写访问摘要，失败或中断仍保留日志和请求关联。返回 503 的就绪失败没有抛异常时，只记录失败摘要，不伪造异常。

诊断日志保留错误类型／代码、经过处理的摘要、最多 12 个调用位置及有界 cause／AggregateError；进程级未捕获异常和未处理 rejection 写 fatal，然后关闭应用并以状态 1 退出。业务不得“完整记录异常再原样抛给统一 filter”，避免同一异常重复输出；真正独立的降级／重试事件可记录自己的语义。

统一保护逻辑会遮盖敏感字段、已知数据库口令、凭据 URL、Bearer／键值形式的秘密及 SQL 文本；异常只读取允许的诊断属性，忽略任意附加 SQL、参数及请求对象。字符串最多输出 2000 字符，对象最多 5 层／每层 40 个属性，数组最多 20 项，cause 最多 3 层、每个 AggregateError 最多 3 项。字段脱敏与文本清洗共同使用，不能自动识别任意无标记的敏感自由文本：调用者仍须使用安全固定消息与明确业务字段，禁止整包记录请求、响应、配置和身份凭据。

通用 HTTP 错误返回 statusCode 和 requestId，业务错误另含 code 和 message。正常 SIGTERM／SIGINT 由 main 明确串行执行 app.close、写 shutdown_completed、刷新日志和关闭开发 worker，完成后退出码为 0；应用生命周期钩子仍由 app.close 执行。异常退出走同一关闭路径，退出码为 1。强制杀进程或断电不在刷新保证内。

| 路由              | 正常                   | 不健康                          |
| ----------------- | ---------------------- | ------------------------------- |
| GET /health/live  | 200，`{"status":"ok"}` | 不检查数据库                    |
| GET /health/ready | 200，`{"status":"ok"}` | 503，`{"status":"unavailable"}` |

探针通过 `@Public()` 公开最小状态。全局 IdentityGuard 对业务路由执行会话和权限检查。

就绪执行 SELECT 1，响应等待上限 1 秒，pg 查询读取期限 800ms；共用一个在途检查，避免超时后堆积查询，连接获取仍受数据库 5 秒超时约束。读取期限不是 SQL 强制取消保证；探针只运行无写入的固定查询，成功时归还连接；查询失败或读取超时后，先关闭该客户端再释放 QueryRunner，防止业务请求复用仍忙的连接。关闭期间就绪为不可用，数据库故障不使存活检查失败。首次数据库连接失败会阻止 Nest 启动，因此不能声称启动期间探针已经监听。

## 验收

```sh
pnpm verify       # 类型、Lint、格式、边界与反例、单元、轻量 HTTP、构建
pnpm verify:all   # 上述全部 + 真实隔离数据库、迁移和 ESM 启停
```

完整验收需要先 `pnpm db:up`。测试显式使用本地夹具默认账号；改过开发账号时通过 `TEST_DATABASE_PORT`、`TEST_DATABASE_USERNAME`、`TEST_DATABASE_PASSWORD` 提供测试凭据，账号需要创建数据库权限。不会读取 `.env` 或普通 `DATABASE_*` 来选择测试目标，地址固定 127.0.0.1。

每次运行独立分配 `gnester_lite_test_<随机标识>` 数据库、`.test-dist/run-*` 编译／迁移目录和系统临时目录内的生产运行包。完整测试会用冻结锁文件、离线方式在该运行包安装仅生产依赖，先执行 pnpm install 确保本地 store 已准备；不会修改当前 checkout 的依赖。正常完成和测试失败都会清理本次资源，保留开发库和其他运行目录；强制杀进程等情况可能留下资源，应核对所属运行后再清理。相同 checkout 的集成测试可并发，普通 build/verify 仍应避免同时写共享 dist。

真实验收覆盖 Nest 连接、健康变化、迁移生成／执行／插入／回退、跨工作目录 ESM 启动、忽略生产 `.env`、SIGTERM 最终日志刷新／连接释放、开发格式化 worker 关闭、无开发依赖的生产启动、配置／数据库／监听失败和进程级异常退出。迁移 fixture 的 `migration_probe` 仅是一次性验证表。

单独执行：`pnpm typecheck`、`pnpm lint`、`pnpm format:check`、`pnpm check:boundaries`、`pnpm test`、`pnpm test:e2e`、`pnpm test:integration`。`pnpm format` 自动整理格式。验收不等于业务完成、提交、部署或生产验证，实际执行记录见共享 PRD。

## OpenAPI

开发和测试环境提供 `/docs` 与 `/docs-json`。仓库中的 [openapi.json](openapi.json) 包含管理接口的请求、响应、筛选参数，以及文件、CSV 和 SSE 的媒体类型。

`pnpm run openapi:export` 在离线模式重新生成快照。CI 通过 `pnpm run openapi:check` 比对快照，运行时无需连接数据库。要输出到其他位置，可在构建后执行 `node dist/commands/openapi-export.js --out <path>`。

开发检出执行 `pnpm install` 后，Husky 会在提交前运行静态检查。紧急情况下可使用 `git commit --no-verify` 跳过本次检查。

## 参与贡献与安全上报

[贡献指南](CONTRIBUTING.md) · [行为准则](CODE_OF_CONDUCT.md) · [私密安全上报](SECURITY.md) · [开源协议](LICENSE)
