# 生产部署、备份与恢复

以下示例使用同一台 Linux 主机上的 Docker Compose 与宿主机 Caddy。浏览器通过同一个 HTTPS 域名访问页面和 API。反向代理直连只绑定在回环地址的后端，所以 API 的可信代理跳数为 1。

## 启动栈

将 `gvueter-lite` 和 `gnester-lite` 放在同级目录，在后端根目录创建权限为 600 的 `.env`。设置独立的 `DATABASE_NAME`、`DATABASE_USERNAME`、随机 `DATABASE_PASSWORD`，以及 `COOKIE_SECURE=true`、`WEB_PORT=127.0.0.1:8080`。将下面的本地覆盖配置保存为 `compose.https.yaml`，供宿主机代理直连 API。

```yaml
services:
  backend:
    ports:
      - '127.0.0.1:3001:3000'
```

```sh
export COMPOSE_FILE=compose.prod.yaml:compose.https.yaml
docker compose config --quiet
docker compose build
docker compose up -d --wait postgres
docker compose run --rm backend node node_modules/typeorm/cli.js migration:run -d dist/database/data-source.js
docker compose run --rm backend node dist/commands/admin-init.js admin
docker compose up -d --wait
curl -fsS http://127.0.0.1:3001/health/ready
```

初始化命令只向终端输出一次临时密码，首次登录时修改。遗失超级管理员密码时，在受控终端执行 `docker compose exec backend node dist/commands/admin-recover.js admin`。此操作会撤销该账号的现有会话。

## 认证器与密码恢复

启用认证器前，使用 `openssl rand -hex 32` 生成部署专用的 `AUTHENTICATOR_KEY` 并写入受保护的环境配置。所有后端实例使用同一密钥，恢复数据库时同时恢复该密钥。直接替换密钥会使已绑定的认证器无法校验。

默认部署的 Gvueter Lite 使用真实接口。已绑定认证器的用户输入账号和密码后，按提示输入六位动态码。持有一次性恢复码的用户可以在登录页选择「忘记密码？」→「使用一次性恢复码」。Mock 演示不提供恢复码入口。

绑定、解绑和生成恢复码可在完整版 Gvueter 的个人中心「账号安全」中完成。绑定时需要验证当前密码并保存一次性恢复码。已绑定的账号生成新恢复码或解绑时还需要输入新的六位验证码。找回密码会一次性消耗恢复码、解绑认证器并撤销全部会话。管理员发放临时密码时会撤销该账号的全部会话。已绑定认证器的账号仍须通过动态码登录，也可以凭此前保存的恢复码自助找回；未绑定认证器的账号在管理员重置后旧恢复码失效。受控终端执行超级管理员恢复会解除认证器绑定并清除恢复码。

## HTTPS、Cookie 与实时通知

将域名 DNS 指向入口主机并开放 TCP 80、443。安装 Caddy 后，将示例中的 `{$ADMIN_DOMAIN}` 替换为实际域名，或在 Caddy 服务环境设置该变量。示例保留请求 Host，API 使用代理设置的客户端地址和协议，事件流即时转发。先运行 `caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile` 再重载服务。检查首页、登录、刷新后恢复会话、写操作及通知流。签发和续期证书需要可达的实际域名。[Caddy 配置](../deploy/Caddyfile.example) · [反向代理指令](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

使用 Nginx 作为同一位置的 TLS 入口时，可将以下片段放入 http 上下文，将域名与证书路径替换为实际值。后端继续执行文件类型、体积和导入行数限制。SSE 的查询参数包含会话上下文，示例因此关闭 API 访问日志。需要 API 日志时，使用省略查询字符串和凭证的格式。[Nginx 代理指令](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)

```nginx
server {
    listen 443 ssl;
    server_name admin.example.com;
    ssl_certificate /etc/nginx/tls/fullchain.pem;
    ssl_certificate_key /etc/nginx/tls/privkey.pem;

    location /api/ {
        access_log off;
        client_max_body_size 11m;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_read_timeout 1h;
        proxy_pass http://127.0.0.1:3001;
    }
    location / {
        proxy_pass http://127.0.0.1:8080;
    }
}
server {
    listen 80;
    server_name admin.example.com;
    return 308 https://admin.example.com$request_uri;
}
```

## 环境速查

生产镜像读取注入的环境变量与 `config/default.yaml`。Compose 使用宿主机的 `.env` 做变量替换。额外变量需在服务的 environment 中传入。

| 分组        | 参数                                                                                                        | 生产栈用法                                                                                        |
| ----------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 数据库凭据  | DATABASE_NAME、DATABASE_USERNAME、DATABASE_PASSWORD                                                         | Compose 必填，密码由部署方生成和保管                                                              |
| 数据库连接  | DATABASE_HOST、DATABASE_PORT、DATABASE_SSL                                                                  | 栈内 postgres:5432，SSL 默认 false。使用外置数据库时按证书和网络设置覆盖                          |
| HTTP        | NODE_ENV、HOST、PORT、WEB_PORT                                                                              | 镜像 production、容器 0.0.0.0:3000。WEB_PORT 为前端映射端口，本指南限定回环地址                   |
| 会话与退出  | COOKIE_SECURE、TRUST_PROXY、SHUTDOWN_TIMEOUT_MS                                                             | HTTPS 使用 true；单一可信代理使用 1；默认退出期限 10000 ms                                        |
| 日志        | LOG_LEVEL、LOG_FORMAT                                                                                       | 生产默认 info、json。日常通过容器日志读取                                                         |
| 扩展        | APP_EXTENSIONS                                                                                              | 默认沿用 YAML 的 `all`。Lite 前端可用 `none`，或填写逗号分隔的[扩展清单](reference.md#选择扩展)。 |
| 限流        | RATE_LIMIT_ENABLED、RATE_LIMIT_WINDOW_MS、RATE_LIMIT_LOGIN_MAX、RATE_LIMIT_UPLOAD_MAX、RATE_LIMIT_WRITE_MAX | 生产默认开启；窗口 60000 ms，登录、上传、写入默认上限分别为 20、30、120                           |
| 文件        | STORAGE_DRIVER、STORAGE_LOCAL_DIR、STORAGE_MAX_FILE_SIZE_MB                                                 | 默认 local，Compose 持久卷挂到 /app/uploads，默认上限 10 MiB。调整上限时同步核对代理的请求体限制  |
| 对象存储    | STORAGE_S3_REGION、STORAGE_S3_BUCKET、STORAGE_S3_ACCESS_KEY_ID、STORAGE_S3_SECRET_ACCESS_KEY                | 选择 s3 时配置访问区域、桶和凭据，通过部署环境注入                                                |
| S3 兼容服务 | STORAGE_S3_ENDPOINT、STORAGE_S3_FORCE_PATH_STYLE                                                            | 可选。MinIO 等服务可指定 endpoint 和路径风格                                                      |
| 前端构建    | VITE_API_MODE                                                                                               | 生产 Compose 构建时设为 real，通过同源 /api 访问后端                                              |

切换扩展时请让全部后端实例使用相同的清单。关闭 `jobs` 会同时移除任务接口和轮询器，需另行安排过期记录清理。关闭 `tasks` 会暂停导出队列的处理与维护。仅想停用自动调度时保留 `jobs` 并设置 `SCHEDULER_ENABLED=false`。所有模式共用数据库迁移和备份流程。

## 备份、演练与维护

以下命令沿用上文的 COMPOSE_FILE。将数据库备份和文件备份放到受权限保护且独立于运行卷的存储中。使用本地存储时备份 uploads 卷，使用对象存储时配置桶版本或备份。需要数据库和附件在同一时点恢复时，安排暂停写入的窗口。

```sh
umask 077
backup="gnester-$(date -u +%Y%m%dT%H%M%SZ).dump"
docker compose exec -T postgres sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup"
docker compose exec -T postgres pg_restore --list < "$backup" > "$backup.list"
# 在独立的新数据库演练。createdb 成功后才继续恢复。
docker compose exec -T postgres sh -c 'createdb -U "$POSTGRES_USER" gnester_restore_drill' &&
  docker compose exec -T postgres sh -c 'pg_restore --exit-on-error --no-owner -U "$POSTGRES_USER" -d gnester_restore_drill' < "$backup"
```

将演练应用连接到恢复库，核对用户、审计、文件元数据和可下载附件。生产升级前保留可用备份，正式覆盖或切换生产库需单独确认。

内置调度默认开启，每 30 秒检查到期任务（`SCHEDULER_POLL_INTERVAL_MS` 范围 5000–300000）。超管可在“系统管理 → 定时任务”配置五段 UTC Cron、手动执行和查看历史。升级前执行迁移。已使用宿主机 cron 的部署先设置 `SCHEDULER_ENABLED=false`，撤下重复计划后再启用内置调度。保留 CLI 供手工维护；以下 crontab 示例用于继续采用外部调度的部署。默认保留最近 7 天的过期会话和写入回执，`--audit-days=0` 保留审计日志。

```sh
docker compose exec -T backend node dist/commands/maintenance-cleanup.js --dry-run --sessions-days=7 --writes-days=7 --audit-days=0
```

```cron
15 3 * * * cd /srv/gnester-lite && COMPOSE_FILE=compose.prod.yaml:compose.https.yaml docker compose exec -T backend node dist/commands/maintenance-cleanup.js --sessions-days=7 --writes-days=7 --audit-days=0 >> /var/log/gnester-maintenance.log 2>&1
```

运行账号需能操作该 Compose 栈并写入日志。保留清理输出并轮转日志，通过就绪探针和一次真实读写验收升级。
