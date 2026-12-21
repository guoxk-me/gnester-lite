# Gnester Lite 使用参考

[快速启动](../README.md) · [业务开发教程](development.md) · [English](reference.en.md)

```mermaid
flowchart LR
    Browser[浏览器] --> Edge[Caddy 或 Nginx · HTTPS]
    Edge --> Web[Vue 静态页面]
    Edge --> API[NestJS 同源 API]
    API --> DB[(PostgreSQL)]
    API --> Files[本地卷或 S3]
```

`pnpm admin:init` 和 `pnpm admin:recover` 都通过 [runAdminCommand](../src/commands/admin-command.ts) 创建独立的 Nest 应用上下文，使用数据库入口配置。命令只加载数据库和超级管理员所需的角色、用户、会话服务，不监听 HTTP 端口，也不启动定时任务或资源导出 Worker。临时密码仅在成功创建或恢复时打印一次。

## 选择扩展

默认启用常规扩展，已有部署和完整版 `gvueter` 可以沿用原配置。搭配 `gvueter-lite` 时可以只启动核心，或按项目需要添加扩展。

```sh
APP_EXTENSIONS=none pnpm start:dev
# 或只启用字典、批量导入和仪表盘
APP_EXTENSIONS=dicts,imports,dashboard pnpm start:dev
```

核心提供健康检查、认证与会话、用户与角色、登录安全、审计、系统设置、文件上传和内容读取。动态码、恢复码、数据范围和文件引用保护保持生效。开发和测试环境的 `/docs` 只列出当前启用的路由。

在 [默认配置](../config/default.yaml) 中使用 `extensions: all`、`extensions: []` 或 `extensions: [dicts, jobs]`。环境变量 `APP_EXTENSIONS` 接受 `all`、`none` 或逗号分隔的名称，整组覆盖 YAML。HTTP 和数据库命令都会拒绝空值、未知名称和重复项。修改后重启所有实例。

| 扩展              | 启用的能力                                                                 |
| ----------------- | -------------------------------------------------------------------------- |
| `ai`              | 可选模型网关、会话、任务历史和用量统计。需显式启用。                       |
| `departments`     | 部门树与成员管理。关闭后，已有部门归属和角色数据范围仍有效。               |
| `dicts`           | 字典类型、字典项与选项查询                                                 |
| `imports`         | 批量导入用户。同时启用 `dicts` 可导入字典项。                              |
| `notifications`   | 公告、站内信、SSE 和安全及导出提醒。关闭后仍执行会话撤销、密码重置和审计。 |
| `jobs`            | 定时任务管理与执行。仅关闭自动轮询可设置 `SCHEDULER_ENABLED=false`。       |
| `tasks`           | 异步资源清单导出、任务中心及其执行器，可独立于定时任务和通知运行。         |
| `file-management` | 文件列表、统计、引用查询和删除。头像和 Logo 仍可通过核心文件接口访问。     |
| `dashboard`       | 工作台统计                                                                 |
| `system-monitor`  | 进程、数据库和存储监控                                                     |

[AppModule](../src/app.module.ts) 按清单注册路由和服务。切换扩展保留权限目录、实体和迁移历史，无需变更数据库结构。关闭 `jobs` 前安排好过期记录清理。关闭 `tasks` 前先处理排队中的导出，重新启用时会恢复轮询。S3 由 [存储配置](../src/config/storage.config.ts) 独立控制，保留旧桶配置即可在本地上传模式下读取历史对象。

## AI 助手

`GET /api/ai/status` 对已登录用户返回开关和模型名。`all` 保持原有扩展集合。使用完整版 Gvueter 时，先应用仓库迁移，再给后端进程注入 `APP_EXTENSIONS=all,ai` 和 `AI_API_KEY`。启用后缺少密钥会拒绝启动。普通账号还需 `read:Ai`，成员调动和定向通知分别校验 `manage:Department`、`manage:Announcement` 和原有数据范围。关闭扩展后保留历史。

默认地址为 `https://api.deepseek.com`，默认模型为 `deepseek-flash`。可以用 `AI_BASE_URL`、`AI_MODEL` 和 `AI_SUMMARY_MODEL` 指定支持 Chat Completions、流式工具调用和 JSON 输出的服务。仅允许 HTTPS 或本机回环 HTTP。密钥只由服务端读取。上线前核对模型提供方的数据处理要求，任务文本、当前页面信息和必要的工具结果会发送给服务商。

[模型适配器](../src/modules/ai/providers/ai-sdk.provider.ts) 使用 Vercel AI SDK 直连指定服务，无需 Vercel 账号或网关。`AI_PROVIDER` 可选。`api.deepseek.com` 和 `api.openai.com` 分别使用 `deepseek` 和 `openai`，其他地址默认使用 `openai-compatible`。使用 OpenAI 时设置 `AI_PROVIDER=openai` 和 `AI_MODEL`，默认连接 `https://api.openai.com/v1`。使用代理时通过 `AI_BASE_URL` 指定地址，可用 `AI_PROVIDER` 明确选择适配器。

`ToolLoopAgent` 从服务端历史生成当前轮的回复和工具请求。浏览器负责展示预览、收集确认和调用业务接口，关闭页面后需要重新打开助手继续。

- 配额见 [默认配置](../config/default.yaml) 的 `ai` 段。默认每次任务最多 30 次模型调用，包含摘要。单次最多输出 4096 个 token。每个账号每分钟最多发起 60 轮，按 UTC 日期累计提供方返回的输入和输出用量。默认每日 200 万 token，达到后拒绝下一轮。最后一轮的实际输入在响应后才可结算。
- `POST /api/ai/conversations/:id/completions` 通过 SSE 返回文本、工具调用和结束状态。写入工具的 `tool-call` 事件附带 `approvalId`，用于关联确认请求，实际确认仍绑定工具名和参数。`PATCH /api/ai/runs/:id` 记录确认、逐步结果或停止请求。网关不代替用户提交业务写入。业务请求携带 `X-Operation-Id` 和 `X-AI-Run-Id`，后者仅用于审计关联。
- 会话、任务、工具参数及结果保存在 PostgreSQL。包括超级管理员在内，每个账号只能访问自己的历史。删除会话会级联删除消息、步骤和任务，保留审计和每日用量。迁移尝试开启 `pg_trgm`，权限或扩展缺失时仍可用 `ILIKE` 查询。
- 代理必须透传流式响应。见 [Caddy 示例](../deploy/Caddyfile.example)。摘要失败时保留任务原文和回复片段。

## 已实现 API 概览

- **鉴权与个人安全**：`GET /api/auth/session`、`POST /api/auth/login`、`POST /api/auth/logout`、`POST /api/auth/change-password`、`PATCH /api/auth/profile`、`GET /api/auth/sessions`、`DELETE /api/auth/sessions/:id`、`DELETE /api/auth/sessions/others`、`DELETE /api/auth/sessions`
- 已登录用户解锁屏幕时，通过 `POST /api/auth/verify-password` 核验当前密码。验证成功会延长空闲期限，最晚至本次登录的绝对到期时间。验密与登录共用限流额度和账号的 15 分钟失败计数。成功登录、成功验密或管理员解锁会重置该计数。验密失败触及阈值时返回 `429 LOGIN_RETRY_LATER` 并撤销当前会话。此前已锁定的账号会直接收到 429。验密结果以 `auth.unlock_screen` 写入审计。
- **系统管理（`@SuperAdminOnly()`）**：
  - 定时任务通过 `GET /api/jobs` 列出，`PATCH /api/jobs/:id` 更新配置，`POST /api/jobs/:id/run` 手动触发，`GET /api/jobs/:id/runs` 查询历史。内置清理过期会话、幂等回执、旧审计日志和任务历史四项任务，审计清理默认关闭。PostgreSQL 会话级 advisory lock 防止同一任务并发执行。
  - `SCHEDULER_ENABLED` 控制自动调度，`SCHEDULER_POLL_INTERVAL_MS` 默认 30000，接受 5000–300000 毫秒。已有外部 cron 时先关闭内置调度，移除重复计划后再启用。
  - 用户管理：`GET/POST /api/users`、`GET/PATCH/DELETE /api/users/:id`、`POST /api/users/:id/reset-password`
  - 角色管理：`GET /api/roles/permissions`、`GET/POST /api/roles`、`GET/PATCH/DELETE /api/roles/:id`
  - 新建角色省略 `permissions` 时没有权限。更新角色省略该字段会保留原授权，传入 `[]` 才会清空，`null` 和格式错误的授权项返回 400。
  - 在线会话：`GET /api/sessions`、`DELETE /api/sessions/:id`
  - 系统监控通过 `GET /api/system/monitor` 返回当前进程、内存、CPU、PostgreSQL、存储及业务表统计。自动刷新保留原会话空闲期限。同一进程共享 3 秒监控快照。审计表的 PostgreSQL 行数估计达到 10,000 后显示估算值。活跃连接数仅统计当前数据库角色可见的活动，具有 `pg_read_all_stats` 权限的角色可查看其他角色的活动。
- **审计日志**：持有 `read:AuditLog` 可查询 `GET /api/audit-logs` 或调用 `GET /api/audit-logs/export`。CSV 使用相同的筛选条件和数据范围，最多返回 5,000 行。`X-Export-Truncated: true` 表示仍有匹配项。导出写入 `audit.exported` 审计记录。
- **登录安全**：审计读取权限允许访问 `GET /api/security/login-overview` 和 `GET /api/security/failed-logins`。超级管理员使用 `POST /api/security/login-locks/:id/unlock` 解锁，系统记录 `admin.login_unlocked`。
- 发布公告时，只有省略 `targetScope` 才默认使用 `all`。指定 `users`、`departments` 或 `roles` 时，`targetIds` 必须包含有效的 UUID。范围拼错或标识格式错误会返回 HTTP 400，整次发布取消。
- **数据范围**：部署前运行角色数据范围迁移。现有角色默认全部数据，角色可选全部、本部门及子部门、本部门、本人和自定义部门。部门、审计、文件和公告接口会核验当前用户的数据范围。
- **系统参数**：`GET /api/settings/public` 返回登录前可用的站点品牌和有效上传策略 `upload`。具有 `manage:Setting` 权限的用户通过 `GET /api/settings` 读取站点、安全与上传策略。编辑时使用 `PATCH /api/settings` 只提交改动字段，例如 `{"site":{"footerText":"运营中心"}}`。服务端合并不同字段的并发修改，同一字段以最后一次保存为准。旧客户端仍可通过 `PUT /api/settings` 保存完整配置。上述请求可加 `?include=watermark` 获取 `watermarkEnabled` 和 `watermarkText`。旧客户端保存其他设置时，服务端保留已配置的水印。旧站点默认关闭水印。部署时先运行迁移。安全分组里的临时密码规则保持只读。
- **仪表盘**：`GET /api/dashboard/overview?days=7|30` 按 UTC 日期汇总。同时具有审计读取权限和全部数据范围的账号获取全局统计，其余账号获取个人统计。
- **批量导入**：`POST /api/users/import` 仅超级管理员可用，`POST /api/dicts/types/:typeId/items/import` 需要 `manage:Dict`。每次 1–500 行。响应列出成功数、失败数及错误行，用户导入在本次响应中返回临时密码。
- **探针**：`GET /health/live`、`GET /health/ready`

### 资源管理与异步导出

升级前在目标库核对 `pnpm migration:show`，按顺序应用 `1765000000000-ResourceTasks` 和 `1765050000000-GuardSiteLogoReferences` 后再启动新版服务。引用视图统计用户头像和站点 Logo 中的 `/api/files/{id}/content`，兼容末尾的斜杠、查询参数和片段。触发器协调引用写入和文件删除。其他业务引用需单独接入。

修改 Logo 时，服务用请求的 `Host` 判断 HTTPS 地址是否指向外站，结果只写入内部字段 `is_external_logo`。反向代理需保留原始 `Host`。多域名部署建议站内文件使用相对路径。旧配置未记录站点域名，迁移后仍保护路径匹配的文件，直到 Logo 地址变更。单独回滚 `GuardSiteLogoReferences` 会恢复原引用规则并保留任务。继续回滚 `ResourceTasks` 会删除引用视图、触发器和任务历史及结果，保留原文件。

`GET /api/files/summary` 返回当前数据范围内的统计，`GET /api/files/:id/references` 返回引用来源。持有文件管理权限的用户可通过 `POST /api/tasks/resource-export` 导出资源元数据，每人同时最多一个任务，每次最多 10,000 条。`GET /api/tasks` 展示本人最近 50 个任务。下载 JSON 时再次核验数据范围，终态任务及结果在七天后清理。异步导出与 `/api/jobs` 的定时调度配置分开管理。

## Docker 全栈一键部署

与同级目录的 `../gvueter-lite` 配合，通过 [compose.prod.yaml](../compose.prod.yaml) 一键启动 PostgreSQL + 后端 + 前端 Nginx（默认暴露 `http://127.0.0.1:8080`，Nginx 自动将 `/api/` 同源反代至 `backend:3000` 并保留 `Host` 头以通过 CSRF 校验）：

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

`src/modules/jobs/` 管理任务与历史。迁移 [1764850000000-CreateScheduledJobsTables.ts](../src/database/migrations/1764850000000-CreateScheduledJobsTables.ts) 建立两张表并初始化四项内置任务。

```text
config/default.yaml          单份非敏感配置内容
src/
  main.ts                    读取配置、创建 Nest 应用并监听端口
  bootstrap/
    http.ts                  注册请求日志、安全头、限流和请求体限制
    lifecycle.ts             处理进程信号、异常退出、关闭超时和日志刷新
  app.module.ts              根模块装配，消费已校验快照
  commands/                  管理员、维护清理与 OpenAPI 导出命令
  common/                    中立跨模块契约（AppError、密码、Token、鉴权装饰器）
  config/
    configuration.ts         读取 YAML 和环境变量，按入口生成只读配置
    config.module.ts         将当前入口的配置快照注册到 Nest
    *.config.ts              各组默认值、Zod 规则与环境变量
    validation.ts            配置错误、通用校验和环境变量读取
  database/
    database.config.ts       纯选项装配及显式实体登记
    database.module.ts       Nest 连接生命周期
    data-source.ts           独立迁移 CLI 入口
    migrations/              按时间顺序执行的 TypeORM 迁移
  logging/                   Pino 配置、日志保护、请求关联及安全错误响应
  health/                    最小存活／就绪探针
  modules/
    auth/                    登录、会话和账号安全接口
    identity/                身份守卫、数据范围和跨模块编排
    dicts/                   字典接口、请求校验及持久化示例
    users/                   用户管理接口与可单独加载的数据模块
    departments/             部门与成员管理
    roles/                   角色管理接口与请求校验
    access/                  角色实体、权限目录与 RBAC 判断
    sessions/                在线会话管理和会话生命周期
    audit/                   审计查询、导出与日志存储
    security/                登录安全概览、失败日志与解锁
    files/                   文件管理与上传策略
    settings/                站点设置与系统策略
    notifications/           公告、站内信和事件流
    jobs/                    定时任务与执行历史
    tasks/                   导出队列、任务接口和执行器装配
    dashboard/               工作台统计
    system-monitor/          系统监控接口
test/
  integration/               真实数据库、迁移、鉴权/RBAC/审计和 ESM 启停验收
  e2e/                       使用数据库替身的轻量 HTTP 验收
  fixtures/                  显式测试配置与迁移验证实体
examples/projects/           受类型检查和单测覆盖的 CRUD 模板
scripts/
  template.mjs               初始化项目、生成后端模块
  check-boundaries.mjs       校验模块依赖和实体登记
  test-integration.mjs       隔离数据库测试准备与清理
  start-production.mjs       生产启动入口
.github/workflows/ci.yml     GitHub Actions CI（verify + 真库 integration）
```

> 从 [AppModule](../src/app.module.ts) 找到业务模块。以 [字典模块](../src/modules/dicts/dicts.module.ts) 为例，控制器直接调用本域服务查询，涉及审计的写操作交给 [DictsAdminService](../src/modules/identity/dicts-admin.service.ts)。

## YAML 与环境变量

使用 `yaml` 读取配置。优先级为 **进程环境 > 开发环境的可选 .env > config/default.yaml > 各组缺省值**。启动时必须提供该 YAML 文件。加载器只读取这一份 YAML，不做 `${VAR}` 插值。

| env                               | YAML 路径                         | 约束                                                  |
| --------------------------------- | --------------------------------- | ----------------------------------------------------- |
| NODE_ENV                          | 不在 YAML 中                      | development（缺省）、production、test；先于 .env 决定 |
| HOST / PORT                       | http.host / http.port             | HTTP 入口必填；端口 1–65535                           |
| DATABASE_HOST / DATABASE_PORT     | database.host / database.port     | PostgreSQL 地址及端口                                 |
| DATABASE_NAME / DATABASE_USERNAME | database.name / database.username | 非空字符串                                            |
| DATABASE_PASSWORD                 | 禁止放进 YAML                     | 由 env 提供，不可空                                   |
| DATABASE_SSL                      | database.ssl                      | env 仅接受 true / false；启用时使用驱动的证书校验     |

生产环境不自动读取 `.env`，测试必须显式传入配置。加载器在读取 `.env` 前决定运行模式，整个过程不会修改 `process.env`。Nest 不会回退到未校验的环境变量。HTTP 服务、迁移和管理员命令共用数据库配置。迁移和管理员命令无需提供 HTTP 组，但会校验已提供的 HTTP 参数。

环境变量覆盖前会校验整份 YAML。未知字段、重复键、标签、别名及非法值都会阻止启动，错误只显示字段名。升级时请检查 `storage.maxFileSizeMb`，填写 1 到 100 之间的数值（MiB），或省略该字段使用默认值 10。即使已设置环境变量，YAML 中的布尔值、空值和数组也会被拒绝。环境变量留空会报错，唯一例外是可选的 `AUTHENTICATOR_KEY`，留空表示未配置。

### 修改和使用配置

各入口调用 [readConfiguration](../src/config/configuration.ts) 读取并冻结配置。[registerConfiguration](../src/config/config.module.ts) 用 Nest 的 `registerAs` 注册当前入口的配置组。业务模块按需注入，修改配置后重启服务。禁止业务文件直接读取环境变量或导入 CLI DataSource。

| 配置组       | 定义                                                       | 使用场景                                                                               |
| ------------ | ---------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `http`       | [http.config.ts](../src/config/http.config.ts)             | 监听地址、代理、Cookie 和退出超时                                                      |
| `database`   | [database.config.ts](../src/config/database.config.ts)     | HTTP 和迁移共用的连接参数，实体登记见 [数据库装配](../src/database/database.config.ts) |
| `auth`       | [auth.config.ts](../src/config/auth.config.ts)             | 认证器密钥，仅通过环境变量提供                                                         |
| `logging`    | [logger.config.ts](../src/config/logger.config.ts)         | 日志级别和输出格式                                                                     |
| `storage`    | [storage.config.ts](../src/config/storage.config.ts)       | 本地文件、S3 和上传大小                                                                |
| `extensions` | [extensions.config.ts](../src/config/extensions.config.ts) | 启用的 HTTP 扩展与后台执行器                                                           |
| `scheduler`  | [scheduler.config.ts](../src/config/scheduler.config.ts)   | 定时任务开关和轮询间隔                                                                 |
| `rateLimit`  | [rate-limit.config.ts](../src/config/rate-limit.config.ts) | 登录、上传和其他写请求的限流策略                                                       |

以调度为例，修改默认轮询间隔可以编辑 `config/default.yaml` 的 `scheduler.pollIntervalMs`，也可以用 `SCHEDULER_POLL_INTERVAL_MS` 单独覆盖当前部署。新增同组配置时，在对应的 `*.config.ts` 中声明 Zod 规则和环境变量，按需补充非敏感默认值、[环境变量示例](../.env.example) 和[配置测试](../src/config/configuration.spec.ts)。消费方类型由工厂推导。

```ts
import { Inject, Injectable } from '@nestjs/common';
import { getConfigToken, type ConfigType } from '@nestjs/config';
import type { schedulerConfig } from '../../config/scheduler.config.js';

@Injectable()
export class JobsAdminService {
  constructor(
    @Inject(getConfigToken('scheduler'))
    private readonly scheduler: ConfigType<typeof schedulerConfig>,
  ) {}
}
```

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

控制器和请求校验放在对应业务模块。简单 CRUD 在一个模块内使用 `TypeOrmModule.forFeature` 和 `@InjectRepository`。只有其他模块或命令需要复用持久化能力时，才拆出数据模块。例如 [UsersModule](../src/modules/users/users.module.ts) 装配用户管理接口，[UsersDataModule](../src/modules/users/users-data.module.ts) 单独提供用户读写，管理员命令可以直接复用。

跨模块操作由 `identity` 编排。业务模块按需注册编排服务，控制器可以使用身份装饰器、请求类型和数据范围服务。数据层只能访问自己的实体，不反向依赖控制器、编排服务或其他模块的持久化实现。公开文件与允许的跨模块引用由 `pnpm check:boundaries` 检查。

实体与 Repository 由业务模块拥有。仅 `database/database.config.ts` 可通过检查器中的**精确实体文件清单**登记元数据，系统参数实体也在此登记。业务使用 DI Repository/DataSource，不能导入最终 options 或 CLI 实例。跨模块事务中，各参与服务使用编排层显式传入的同一个 `EntityManager` 操作自身实体。

config/common 不依赖业务或数据库装配；logging/health 不读取业务私有数据。根装配可以组合具体模块。集中测试也没有任意访问业务私有文件的豁免。

新增能力的步骤：

1. 确定拥有者、公开能力和调用方向，先扩展现有职责；确有新职责时再建模块。
2. 小模块主要文件就近放置，只在真实分组需要时创建子目录；保持 Controller → Service → TypeORM。
3. 在 `scripts/check-boundaries.mjs` 登记模块公开文件与必要的精确例外，增加对应违规反例；不要豁免整个目录。
4. 有获准实施的实体后，再登记实体、生成并审阅迁移。标量 FK 元数据与数据库约束须一致。
5. 普通单元测试就近；真实事务、迁移、跨模块和 HTTP 验收放集中测试目录。执行快速检查及阶段要求的完整验收。

边界检查使用已有 TypeScript 解析器，覆盖直接／类型／动态导入、直接及先导入后导出的再导出、别名和路径变体、循环依赖；拒绝运行源码中的计算式动态导入。它负责文件依赖，不能证明运行时事务和授权正确，后续业务仍需行为测试。

后端独立生成共享目录型 CRUD 的步骤见[业务开发教程](development.md)。前端仓库的 `gen:module` 支持 `--with-backend --with-data-scope`，可生成带创建者及部门归属的实体、迁移和控制器。控制器与服务位于 `src/modules/<name>/`，`--apply-backend-wiring` 将模块登记到 `AppModule`。只有开启数据范围时，生成的模块才导入 `IdentityModule`。列表与总数按可见创建者过滤，读写范围外的记录返回 `404 RECORD_NOT_FOUND`。双仓改动先推后端，后端 CI 通过后再推前端并检查 paired 工作流。

## 接入业务实体

以 [字典模块](../src/modules/dicts/dicts.module.ts) 为例，新增实体时按以下顺序接入。

1. 在所属模块创建实体，在 [database.config.ts](../src/database/database.config.ts) 的 `databaseSchema()` 登记，并把实体文件的精确路径加入 [边界检查](../scripts/check-boundaries.mjs) 的 `registeredEntities`。该清单供 HTTP 服务和独立迁移命令使用。
2. 在所属模块的 `imports` 添加 `TypeOrmModule.forFeature([DictTypeEntity, DictItemEntity])`，向当前模块提供 Repository。
3. 普通读写直接使用 `@InjectRepository(DictTypeEntity)` 注入的 `Repository<DictTypeEntity>`。事务内从调用方传入的 `manager.getRepository(DictTypeEntity)` 取仓库，让查询、行锁、修改和审计共用同一连接。可参考 [DictsService](../src/modules/dicts/dicts.service.ts)。
4. 按下节生成并检查迁移，在隔离库验证升级、回退和事务回滚。

[isPostgresError](../src/common/postgres-error.ts) 统一识别 PostgreSQL 错误。服务只把已知约束转换为对应的 `AppError`。例如字典编码重复时返回 `409 DICT_TYPE_CODE_EXISTS`。其他数据库错误继续抛出，由全局过滤器记录脱敏诊断。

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

使用 Pino、nestjs-pino 和 pino-http，开发格式化使用 pino-pretty。版本见 [pnpm catalog](../pnpm-workspace.yaml)。日志写标准输出，配置初始化之前的失败使用同步 JSON 标准错误出口；由平台收集和保留，不在应用中维护日志文件或轮转。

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

统一字段为 `timestamp`（ISO 时间）、`level`（字符串）、`service`、`environment`、`pid`、`context`、`event`、`message`；请求内日志自动携带 `requestId`，无需传 Request。HTTP 入口在创建 Nest 应用前调用 `LoggingRuntime.start(configuration)`，Nest 适配器和 PinoLogger 共享同一个日志根。日志 ALS 只用于诊断，不作为身份、权限或事务来源。测试和 OpenAPI 导出若自行创建 [AppModule](../src/app.module.ts)，结束时依次调用 `app.close()` 与 `logging.close()`。

请求日志在 body parser 之前建立上下文，每次由服务端生成 UUID，通过 `X-Request-Id` 返回，不信任外部传入值。每个请求只写一条 `http_request` 摘要，包含 method、路由模板、status、durationMs；未匹配路由只记 `<unmatched>`，异常中断记 499。普通完成摘要为 info，5xx／中断摘要为 warn；未预期的 5xx 异常由全局 filter 另写一条 error 诊断，摘要中不重复堆栈。常规 4xx 不自动记录堆栈；保留 Nest／Express 的合法状态，例如 413／415。

成功完成的 GET／HEAD 存活及就绪探针不写访问摘要，失败或中断仍保留日志和请求关联。返回 503 的就绪失败没有抛异常时，只记录失败摘要，不伪造异常。

诊断日志保留错误类型／代码、经过处理的摘要、最多 12 个调用位置及有界 cause／AggregateError；进程级未捕获异常和未处理 rejection 写 fatal，然后关闭应用并以状态 1 退出。业务不得“完整记录异常再原样抛给统一 filter”，避免同一异常重复输出；真正独立的降级／重试事件可记录自己的语义。

统一保护逻辑会遮盖敏感字段、已知数据库口令、凭据 URL、Bearer／键值形式的秘密及 SQL 文本；异常只读取允许的诊断属性，忽略任意附加 SQL、参数及请求对象。字符串最多输出 2000 字符，对象最多 5 层／每层 40 个属性，数组最多 20 项，cause 最多 3 层、每个 AggregateError 最多 3 项。字段脱敏与文本清洗共同使用，不能自动识别任意无标记的敏感自由文本：调用者仍须使用安全固定消息与明确业务字段，禁止整包记录请求、响应、配置和身份凭据。

通用 HTTP 错误返回 statusCode 和 requestId，业务错误另含 code 和 message。收到 SIGTERM／SIGINT 后，[ApplicationLifecycle](../src/bootstrap/lifecycle.ts) 调用 `app.close()` 执行 Nest 生命周期钩子，随后记录 `shutdown_completed`、刷新日志并关闭开发日志线程，成功后以状态码 0 退出。异常退出走同一关闭路径，退出码为 1。强制杀进程或断电不在刷新保证内。

| 路由              | 正常                   | 不健康                          |
| ----------------- | ---------------------- | ------------------------------- |
| GET /health/live  | 200，`{"status":"ok"}` | 不检查数据库                    |
| GET /health/ready | 200，`{"status":"ok"}` | 503，`{"status":"unavailable"}` |

探针通过 `@Public()` 公开最小状态。全局 IdentityGuard 对业务路由执行会话和权限检查。

就绪执行 SELECT 1，响应等待上限 1 秒，pg 查询读取期限 800ms；共用一个在途检查，避免超时后堆积查询，连接获取仍受数据库 5 秒超时约束。读取期限不是 SQL 强制取消保证；探针只运行无写入的固定查询，成功时归还连接；查询失败或读取超时后，先关闭该客户端再释放 QueryRunner，防止业务请求复用仍忙的连接。关闭期间就绪为不可用，数据库故障不使存活检查失败。首次数据库连接失败会阻止 Nest 启动，因此不能声称启动期间探针已经监听。

## 验收

先用 `pnpm --version` 核对 [package.json](../package.json) 声明的版本。若旧版全局 pnpm 自动切换版本时报 `ENOEXEC`，已安装 Corepack 的 macOS 或 Linux 环境可以在当前终端使用临时入口。确认版本后在同一终端执行首页命令。

```sh
pnpm_bin="$(mktemp -d)"
corepack enable --install-directory "$pnpm_bin" pnpm
export PATH="$pnpm_bin:$PATH"
pnpm --version
```

按需要选择以下检查。

```sh
pnpm check        # 类型、Lint、格式、边界与反例
pnpm verify       # 加上单测、HTTP、构建与脚本测试
pnpm verify:all   # 上述全部 + 真实隔离数据库、迁移和 ESM 启停
```

完整验收需要本地 PostgreSQL，可通过 `pnpm db:up` 启动。测试显式使用本地夹具默认账号；改过开发账号时通过 `TEST_DATABASE_PORT`、`TEST_DATABASE_USERNAME`、`TEST_DATABASE_PASSWORD` 提供测试凭据，账号需要创建数据库权限。不会读取 `.env` 或普通 `DATABASE_*` 来选择测试目标，地址固定 127.0.0.1。

每次运行独立分配 `gnester_lite_test_<随机标识>` 数据库、`.test-dist/run-*` 编译／迁移目录和系统临时目录内的生产运行包。完整测试会用冻结锁文件、离线方式在该运行包安装仅生产依赖，先执行 pnpm install 确保本地 store 已准备；不会修改当前 checkout 的依赖。正常完成和测试失败都会清理本次资源，保留开发库和其他运行目录；强制杀进程等情况可能留下资源，应核对所属运行后再清理。相同 checkout 的集成测试可并发，普通 build/verify 仍应避免同时写共享 dist。

真实验收覆盖 Nest 连接、健康变化、迁移生成／执行／插入／回退、跨工作目录 ESM 启动、忽略生产 `.env`、SIGTERM 最终日志刷新／连接释放、开发格式化 worker 关闭、无开发依赖的生产启动、配置／数据库／监听失败和进程级异常退出。迁移 fixture 的 `migration_probe` 仅是一次性验证表。

单独执行：`pnpm typecheck`、`pnpm lint`、`pnpm format:check`、`pnpm check:boundaries`、`pnpm test`、`pnpm test:e2e`、`pnpm test:integration`。`pnpm format` 自动整理格式。验收不等于业务完成、提交、部署或生产验证。

## 请求校验与响应

以字典项列表为例，从 [控制器](../src/modules/dicts/dicts.controller.ts) 的 `listItems` 可以追到以下约定。

- [请求规则](../src/modules/dicts/dicts.schemas.ts) 用 Zod 声明可接收的字段，通过 `z.infer` 推导参数类型。用 `@Query(schemaPipe(...))` 或 `@Body(schemaPipe(...))` 绑定到路由。单值筛选参数重复传入时返回 HTTP 400 和对应的 `fieldErrors`。
- [分页规则](../src/common/request-fields.ts) 用 `paginationSchema().and(...)` 组合业务筛选条件。默认从第 1 页开始，每页 20 条，最多 100 条，页码上限为 10000。字典项默认每页 50 条，个人活动默认 10 条、最多 50 条，部门成员不设业务页码上限，页码或偏移量超出安全整数范围会返回 HTTP 400。
- [业务 DTO](../src/modules/dicts/dicts.dto.ts) 与控制器同目录，复用业务类型和枚举。`@ApiPagination()` 描述分页参数，`@ApiData(DictItemDto, 200, 'page')` 描述 `data.records` 和 `data.total`，`@ApiDeleted()` 描述删除结果。服务层只依赖 [分页类型](../src/common/pagination.ts) 和业务类型。
- 常规字段错误通过 `AppError.validation` 返回 `VALIDATION_FAILED`，每个字段保留首条错误。批量导入逐行报告错误。依赖当前状态的校验（例如任务保留天数）在事务中读取记录后执行。

## OpenAPI

开发和测试环境提供 `/docs` 与 `/docs-json`。仓库中的 [openapi.json](../openapi.json) 包含管理接口的请求、响应、筛选参数，以及文件、CSV 和 SSE 的媒体类型。

`pnpm run openapi:export` 在离线模式重新生成快照。CI 通过 `pnpm run openapi:check` 比对快照，运行时无需连接数据库。要输出到其他位置，可在构建后执行 `node dist/commands/openapi-export.js --out <path>`。

离线导出默认覆盖 `all,ai` 路由，忽略开发环境的 `.env` 和进程中的业务配置。构建后使用 `--extensions` 和 `--out` 单独核对精简契约，保留仓库的默认快照。

```sh
pnpm build
node dist/commands/openapi-export.js --extensions none --out dist/openapi-core.json
pnpm --dir ../gvueter-lite run check:contract -- --strict --openapi ../gnester-lite/dist/openapi-core.json
```

在 Git 仓库中安装开发依赖后，Husky 会在提交前运行 `pnpm check`。
