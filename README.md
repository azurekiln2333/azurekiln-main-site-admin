# AzureKiln Admin

AzureKilnSite 站点内容管理后台：Node.js + Express 提供 REST API，Vue 3（CDN 版）管理面板，MySQL / 内存双存储。
主站首页（azurekiln-main-site）通过本服务的 `/api/content` 拉取可编辑内容，管理员使用 AzureKiln OAuth2 的管理员账号登录。

## 可管理的内容

| Section | 对应首页区块 | 数据结构 |
| --- | --- | --- |
| `header_nav` | 顶部导航（首页/导航标签、博客/论坛等外链） | `[{ label, type: home\|nav\|link, href }]` |
| `services` | 核心服务三卡片 | `[{ icon, title, desc, href }]` |
| `socials` | 社交媒体矩阵 | `[{ icon, label, href }]` |
| `softwares` | 我的应用软件 | `[{ icon, title, theme, href }]` |
| `tech_supports` | 技术驱动 | `[{ icon, title, subtitle, href }]` |
| `about_paragraphs` | 首页「关于本站」段落 | `[string]` |

`icon` 统一使用 [Material Symbols](https://fonts.google.com/icons) 字符名（如 `article`、`forum`、`cloud_download`）。

## 快速开始

```bash
npm install
copy .env.example .env   # 修改数据库与 SSO 地址
npm run init-db          # MySQL 模式：建表并写入默认内容
npm start
```

无 MySQL 的演示模式：

```bash
# PowerShell
$env:DB_DRIVER="memory"; npm start
```

打开 `http://localhost:3147`，使用 AzureKiln OAuth2 的**管理员**账号登录后即可编辑。

## 管理员鉴权

后台不单独存储账号，走 AzureKiln OAuth2 的**授权码模式**：

1. 浏览器访问 `/`，前端调用 `/api/admin/me`；未登录返回 401，前端跳转 `/oauth/login`；
2. `/oauth/login` 生成 `state` 与 PKCE 的 `code_verifier` / `code_challenge`，
   携带 `client_id` / `redirect_uri` / `state` / `code_challenge` / `code_challenge_method=S256` 跳转 SSO 的 `/oauth2/authorize`；
3. SSO 已登录则直接带 `code` 回调 `/oauth/callback`，未登录则先展示 SSO 登录页；
4. 后台用 `code` + `code_verifier` 向 SSO `/oauth2/token` 换取 `access_token`，存入本地 session（`admin.sid`）；
5. 之后每次 `/api/admin/me` 都用该 token 调 SSO `/oauth2/userinfo` 校验，并要求管理员角色。

### PKCE

SSO 强制要求 PKCE（`code_challenge_method=S256`），不带会被授权端点以 `invalid_request` 拒绝，
令牌交换也会因 `code_verifier` 校验失败返回 `invalid_grant`。实现要点：

- `code_verifier` 为 `crypto.randomBytes(32).toString('base64url')`（43 字符），
  `code_challenge` 为其 sha256 的 base64url；
- `code_verifier` 与 `state` 一起存在服务端内存中，回调时取出参与令牌交换。
  因此**服务重启会丢失未完成的登录**，表现为 `invalid_state` 或 PKCE 校验失败，重新点一次登录即可。

回调地址默认为 `PUBLIC_BASE_URL` + `/oauth/callback`；未配置 `PUBLIC_BASE_URL` 时按请求推导，
因此该地址必须与 SSO 客户端注册的 `redirectUris` 完全一致。

状态码约定（前端据此决定是否跳登录）：

| 状态码 | 含义 | 前端行为 |
| --- | --- | --- |
| `401` | 本地无令牌，或令牌已失效被 SSO 拒绝 | 跳转 `/oauth/login` |
| `403` | 已登录但不是管理员 | 展示权限提示，不跳转 |
| `502` | SSO 不可达或校验异常 | 展示错误提示，**不跳转**（避免死循环） |

### 登录死循环排查

若出现「登录后仍进不去后台、页面在 admin 与 SSO 之间来回跳」，按顺序检查：

1. `ADMIN_CLIENT_SECRET` 是否为空或与 SSO 不一致 —— 表现为回调后 `?error=invalid_client_credentials`；
2. `COOKIE_SECURE=true` 但站点是 HTTP —— 浏览器丢弃 `admin.sid`，后台会直接以
   `?error=insecure_cookie_config` 中断；
3. SSO 中该客户端是否注册了完全一致的回调地址（含协议与端口）；
4. SSO 用户 `role` 是否为 `admin`。

前端内置跳转保护：20 秒内自动跳转超过 2 次即停止并提示，需手动点击「重新尝试登录」。
`GET /oauth/logout` 可清掉本地会话后重新开始。

## API

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/api/health` | 公开 | 健康检查 |
| `GET` | `/api/config` | 公开 | 返回 SSO 地址等前端配置 |
| `GET` | `/api/content` | 公开 | 全部内容（主站消费） |
| `GET` | `/api/admin/me` | 管理员 | 当前登录的管理员信息 |
| `PUT` | `/api/admin/content/:key` | 管理员 | 更新单个 section，body：`{ "value": ... }` |

内容写入经过结构校验（字段、类型、数量上限），非法数据返回 400。

## 主站集成

主站 `content_data.php` 以 5 分钟缓存轮询本服务 `/api/content`：

- 服务可用：首页导航、卡片与「关于本站」段落按后台内容渲染；
- 服务不可达：回退到内置默认值，页面不会报错。

因此**先启动本服务再部署主站**，或直接使用默认值上线后再接入。

## 生产部署建议

- 以 `DB_DRIVER=mysql` 运行，数据库 `azurekiln_admin`；
- 配置反向代理（如 nginx）将 `admin.azurekiln.cn` 指向本服务，并启用 HTTPS；
- `SSO_BASE_URL=https://<你的SSO域名>`；
- 主站 `content_data.php` 中的 `CONTENT_API_BASE` 改为本服务公网地址。
