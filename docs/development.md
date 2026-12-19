# 从空模板到第一个业务模块

先按[快速启动](../README.md#本地启动)准备依赖和本地数据库。本文在后端根目录操作，用一个所有授权成员共享的项目目录演示开发流程。需要按人或部门隔离数据时，先看[数据范围](#按人或部门隔离数据)，选定生成方式后再写入文件。

## 1. 初始化自己的项目

新项目可以在 `pnpm install` 后、复制 `.env` 前执行。保留模板名时可以跳过。

```sh
pnpm init:project -- --name my-admin --db-name my_admin --port 3100
pnpm init:project -- --name my-admin --db-name my_admin --port 3100 --apply
```

- `--name` 使用小写短横线命名。示例把包名设为 `my-admin-server`，开发和生产 Compose 项目名分别设为 `my-admin`、`my-admin-prod`。Compose 默认按项目名区分卷，已有部署改名之前先核对卷和备份。
- `--db-name` 和 `--port` 可省略。指定时同步更新 [YAML 默认值](../config/default.yaml) 和 [环境变量示例](../.env.example)。示例里的 3100 是宿主机 Nest 监听端口，开发数据库默认仍为 15432。
- 命令保留已有的 `.env`、凭据和数据库。若本地配置已存在，检查该文件与进程环境里的覆盖值。新项目复制示例后按首页启动，此时就绪地址为 `http://127.0.0.1:3100/health/ready`。

## 2. 生成并阅读 CRUD

```sh
pnpm gen:module -- --name projects --subject Project --label 项目管理
pnpm gen:module -- --name projects --subject Project --label 项目管理 --apply
pnpm check
```

两个后端命令都默认预览，可显式加 `--dry-run`。`--apply` 才落盘。`--name` 决定路由和文件名，`--subject` 是单数 PascalCase 实体和权限主体，`--label` 是权限目录显示名，省略时使用主体名。比如 `release-notes` 和 `ReleaseNote` 对应 `/api/release-notes`、`release_notes` 表和 `manage:ReleaseNote`。

生成器从 [examples/projects](../examples/projects) 读取下列文件。示例参与类型检查和单测，默认应用及迁移命令不会加载它。生成后应在 `src/modules/projects/` 修改业务代码。

| 文件                                                                                                                           | 从哪里开始改                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| [projects.module.ts](../examples/projects/projects.module.ts)                                                                  | 用 `TypeOrmModule.forFeature` 提供本模块 Repository，注册控制器和服务。           |
| [projects.controller.ts](../examples/projects/projects.controller.ts)                                                          | 给路由加权限、请求管道和 Swagger 元数据，再调用服务。                             |
| [projects.schemas.ts](../examples/projects/projects.schemas.ts)                                                                | 声明可写字段。创建时默认启用，更新时拒绝空对象和陌生字段，只写提交的字段。        |
| [projects.dto.ts](../examples/projects/projects.dto.ts)                                                                        | 分别描述创建、更新和响应的 OpenAPI 类型，同步标注必填项与默认值。                 |
| [projects.service.ts](../examples/projects/projects.service.ts)                                                                | 注入 Repository，分页查询、转义搜索通配符，按更新和删除影响行数识别不存在的记录。 |
| [projects.entity.ts](../examples/projects/projects.entity.ts) 与 [create-projects.ts](../examples/projects/create-projects.ts) | 对齐列名、长度、类型和默认值。安装时生成带时间戳的迁移。                          |
| [projects.schemas.spec.ts](../examples/projects/projects.schemas.spec.ts)                                                      | 先给新字段补默认值、非法输入、部分更新用例。                                      |

手工新增模块时同样需要核对四处登记。

1. 在 [AppModule](../src/app.module.ts) 导入业务模块。生成的模块属于核心，`APP_EXTENSIONS=none` 下也能用。需要可选加载时，在[扩展配置](../src/config/extensions.config.ts) 声明并在 `extensionModules` 注册，移出固定导入。
2. 将实体加入 [databaseSchema()](../src/database/database.config.ts) 的 `entities`，HTTP 服务和 CLI 共享这份清单。
3. 在[边界检查](../scripts/check-boundaries.mjs) 登记 `moduleNames` 和 `registeredEntities` 的精确路径。跨域写入由 `identity` 编排，多个入口共享持久化时再拆数据模块。
4. 把主体和权限加入[权限目录](../src/modules/access/access.types.ts)，按下文验证普通用户的访问范围。

独立生成和前端联合生成共用[注册检查](../scripts/module-registration.mjs)。预览和写入都会检查模块名、路由、表、实体、权限主体和 Swagger DTO，包括未启用的扩展。比如 `Profile` 会与账号的 `UpdateProfileDto` 重名，`type-orm` 会和导入的 `TypeOrmModule` 重名。遇到冲突时换用业务含义更明确的名称。后端独立命令不会覆盖已有模块，也不会执行数据库命令。

## 3. 审阅和验证迁移

应用启动时不自动同步表结构。生成器已创建 `src/database/migrations/<时间戳>-CreateProjectsTable.ts`，首次建表直接审阅它。核实 `up` 只创建预期表，`down` 只撤销这次新增。以下操作只在可丢弃的开发库执行。

```sh
pnpm migration:show
pnpm migration:run
pnpm migration:show
```

`migration:run` 执行全部待运行的迁移。确认示例迁移是最后执行的一条，且示例表中的数据可以丢弃，再验证回退和重新升级。

```sh
pnpm migration:revert
pnpm migration:show
pnpm migration:run
```

以后增加字段，例如在实体里添加可空的 `description` 列，先把隔离库升级到旧版本的最新迁移，再修改实体，运行 `pnpm migration:generate src/database/migrations/AddProjectDescription`。查看 SQL 差异，确认没有无关删表、重建或约束变化。已发布的迁移保持不变。对于非空列，先安排历史数据回填。回退删列会丢失该列的数据，生产迁移按[部署手册](deployment.md)另行确认。

## 4. 接入权限并验收接口

[权限目录](../src/modules/access/access.types.ts) 的 `APP_SUBJECTS` 包含 `Project`，`PERMISSION_CATALOG` 包含 `manage:Project`。前者供[能力工厂](../src/modules/access/ability.factory.ts)判断主体，后者决定可分配的权限。生成器把 `@RequirePermission('manage', 'Project')` 放在控制器上，由全局 [IdentityGuard](../src/modules/identity/identity.guard.ts) 执行。已有普通角色不会自动获得权限。

1. 首次登录修改临时密码。用超级管理员在角色管理中查看权限目录（`GET /api/roles/permissions`），给测试角色添加“项目管理”，保留原有权限。让分配该角色的普通用户重新登录。
2. 请求携带当前会话 Cookie 和登录或改密响应里的 `data.authContext`，后者写入 `X-Auth-Context`。写操作通过同源入口发起。未登录访问列表应返回 401，有效会话缺少业务权限时应返回 403。上下文过期或不一致时会返回 409。
3. 用测试角色依次执行下表。需要只读权限时，另登记 `read:Project` 并在两个读取方法上使用 `@RequirePermission('read', 'Project')`，保留写操作的管理权限。测试只读账号无法写入。

| 请求                                                            | 预期                                              |
| --------------------------------------------------------------- | ------------------------------------------------- |
| `POST /api/projects`，请求体 `{"title":"示例","enabled":false}` | 201，记录 `data.id` 用于后续操作                  |
| `GET /api/projects?page=1&pageSize=20&keyword=示例`             | 200，读取 `data.records` 和 `data.total`          |
| `GET /api/projects/:id`                                         | 200，读取详情                                     |
| `PATCH /api/projects/:id`，请求体 `{"title":"已更新"}`          | 200，`enabled` 仍为 `false`。提交 `{}` 应返回 400 |
| `DELETE /api/projects/:id`                                      | 200，`data.deleted` 为 `true`。再次读取返回 404   |

### 按人或部门隔离数据

上面的共享项目目录对授权角色开放全部记录。个人、部门或自定义范围的业务必须额外约束记录归属。配套前端支持连同页面一起生成带归属字段的模块，从前端目录预览另一个业务示例。

```sh
cd ../gvueter-lite
pnpm run gen:module -- --name contracts --label 合同管理 --subject Contract --fields 'title:string:required' --with-backend --apply-backend-wiring --with-data-scope --dry-run
```

两套前端通过 `--with-backend` 加载[配套生成脚本](../scripts/paired-module.mjs)。先安装两仓依赖，指定 `--backend-dir` 时请使用可信的后端目录。加上 `--apply-backend-wiring` 才会自动登记模块、实体和权限。创建时才应用默认值，PATCH 只写入提交的可编辑字段，空更新返回 400。

前端命令移除 `--dry-run` 后会写入两仓。`--force` 只用于重新生成同一模块，不能借用其他模块的权限主体。它会替换生成文件并更新该模块的权限目录，请事先保存手改内容。生成器会补齐缺失的导入和登记项，遇到规划期间保存的其他改动会停止写入。同一模块只选择一种生成方式，详见[前端开发指南](https://github.com/guoxk-me/gvueter-lite/blob/main/docs/guides/getting-started.md)。

带上 `--with-backend --apply-backend-wiring --force --crud-permissions` 可将 `manage` 拆为查看、新增、编辑和删除。已有角色读取时显示四项权限，管理员提交授权时再按选择写回。生成器不会改库或重写已有建表迁移。反向合并可能扩大只读角色的权限，生成器会拒绝直接切换。确需合并时，先逐个核对角色并单独安排授权和权限目录迁移。

手工接入时导入 `IdentityModule`，用当前登录身份记录创建者和部门，禁止客户端自行指定归属。每次操作调用 [DataScopeService.resolveDataScope](../src/modules/identity/data-scope.service.ts)，把可见创建者条件放入列表、计数、详情、更新和删除的数据库查询。`userIds` 未定义表示全部，空数组表示无人可见。验收时用不同部门的两个用户检查列表与总数，越界访问单条记录应返回 `404 RECORD_NOT_FOUND`，不能改动原记录。

## 5. 扩展配置

已有配置可直接覆盖。例如 `SCHEDULER_POLL_INTERVAL_MS=10000 pnpm start:dev` 把启用的任务轮询间隔改为 10 秒。进程变量优先，其次是开发环境的 `.env`、YAML 和分组默认值。

如需限制每轮查询的任务数，可以按下面的示例新增 `scheduler.batchSize`。这是扩展示例，模板当前没有这个字段。

1. 在 [scheduler.config.ts](../src/config/scheduler.config.ts) 复用现有 `integer` 和 `readEnv`。给 `schedulerDefaults` 增加字段，在 `schedulerConfig` 返回的冻结对象里读取环境变量。

```diff
 const interval = integer(5000, 300000);
+const batchSize = integer(1, 100);
 export const schedulerDefaults = z.strictObject({
+  batchSize: batchSize.default(20),
   enabled: flag.optional(),
@@
   return Object.freeze({
+    batchSize: readEnv(env, 'SCHEDULER_BATCH_SIZE', batchSize, defaults.batchSize),
     enabled: readEnv(
```

2. 在 `config/default.yaml` 的 `scheduler` 下增添 `batchSize: 20`，在 `.env.example` 增添 `# SCHEDULER_BATCH_SIZE=20`。如果生产 Compose 也需要覆盖，在 [backend.environment](../compose.prod.yaml) 透传 `SCHEDULER_BATCH_SIZE`。密钥只通过运行环境注入。
3. [配置入口](../src/config/configuration.ts) 校验并冻结配置，[Nest 注册](../src/config/config.module.ts) 已提供 `scheduler` 分组。[JobsAdminService](../src/modules/identity/jobs-admin.service.ts) 通过 `@Inject(getConfigToken('scheduler'))` 注入 `ConfigType<typeof schedulerConfig>`。将 `this.scheduler.batchSize` 传给 [findDueJobs](../src/modules/jobs/jobs.service.ts)，在 Repository 查询中设置 `take`。
4. 在[配置测试](../src/config/configuration.spec.ts) 更新现有分组断言，添加默认值、YAML 覆盖、环境变量优先、0 和 101 被拒绝的用例。用 `pnpm test src/config/configuration.spec.ts` 单独验证。新增整个分组时还需更新 `yamlDefaults`、入口类型、读取逻辑和 `registerConfiguration`。

## 6. 更新契约与验证

回到后端根目录。导出前确认默认扩展清单，离线导出读取 YAML，不使用开发机的 `.env`。

```sh
pnpm openapi:export
git diff -- openapi.json
pnpm openapi:check
pnpm verify:all
```

核对两条新增路径及五个操作的参数、返回类型和状态码。完整测试需要可创建临时数据库的本地 PostgreSQL 账号，见[验证说明](reference.md#验收)。如果项目配有前端，到对应前端目录运行 `pnpm run check:contract -- --strict`，再测试普通角色和越界访问。
