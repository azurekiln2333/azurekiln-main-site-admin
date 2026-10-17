# QA preview harness — Admin UI redesign

在**没有 MySQL / SSO**的机器上预览与验收 `public/admin.html`。
Harness 是纯 Node 内置模块实现（无新依赖），只读 `public/` 与 `config/default-content.js`，
不改后端、不写 `public/`。

## 启动

```powershell
node .trellis/tasks/10-18-newapi-ui-redesign/qa/preview-server.js
# -> http://127.0.0.1:4173/?mock=admin
```

可选环境变量：

| 变量 | 默认 | 说明 |
|------|------|------|
| `QA_HOST` | `127.0.0.1` | 监听地址 |
| `QA_PORT` | `4173` | 端口（与真实服务 3147 分开，避免撞车） |
| `QA_SCENARIO` | `admin` | 默认场景，等价于给所有请求加 `?mock=` |

自测（起临时端口、逐个打接口，退出码非 0 即失败）：

```powershell
node .trellis/tasks/10-18-newapi-ui-redesign/qa/smoke.js
```

## 模拟的接口

| 方法 | 路径 | 行为 |
|------|------|------|
| GET | `/` 及 `public/**` | 静态托管，`/` → `admin.html`（对齐 `express.static`） |
| GET | `/api/content` | `{ sections }`，数据来自 `config/default-content.js`（深拷贝，初始化 7 个 section） |
| PUT | `/api/admin/content/:key` | 校验数组形状后写入内存并回写 `/api/content`；未知 key → 404；非法值 → 400 |
| POST | `/api/admin/logout` | `{ ok: true }`（真实实现会销毁会话） |
| GET | `/api/admin/me` | 按场景返回 200 / 401 / 403 / 502 / 500 |
| GET | `/__qa/state` | harness 自省：可用场景、已保存记录、最近 50 条请求日志 |
| GET | `/oauth/login`、`/oauth/logout` | 返回占位说明页（真实环境是 302 到 SSO），用于确认按钮可点 |

admin 视图的用户：
`{ id:1, username:'lichengyu', name:'天青窑', avatar:'', role:'admin', isAdmin:true }`。
`avatar` 故意留空，用来验证 initials 头像回退分支；想测图片头像可自行加 `?mock=admin` 后改
`preview-server.js` 里的 `ADMIN_USER.avatar`。

## 场景（gate / 保存失败）

场景通过 `?mock=` 传入，同时也接受更精确的 `?me=`（只影响 `/api/admin/me`）和
`?save=`（只影响保存接口）。页面自身的 `?error=` 由前端消费，harness 不拦截。

### 登录态 / gate（`/api/admin/me`）

| URL | 状态码 | 前端应显示 |
|-----|--------|-----------|
| `/?mock=admin` | 200 | 正常管理界面 |
| `/?mock=nonadmin` | 403 | 「需要管理员权限」卡（文案取 `error_description`） |
| `/?mock=sso` | 502 | 「SSO 暂时不可用」卡，**不会**跳登录页 |
| `/?mock=error` | 500 | 「后台暂时不可用（HTTP 500）」卡 |
| `/?mock=unauth` | 401 | 前端读取 `sessionStorage.azurekiln-admin.loginAttempts`；未达上限直接跳 `/oauth/login`（harness 返回占位页），达到 2 次则显示「登录跳转已暂停」 |

验证登录循环守卫的推荐顺序（同一个标签页内）：

1. 打开 `http://127.0.0.1:4173/?mock=unauth` → 跳到 `/oauth/login` 占位页。
2. 回退到 `/?mock=unauth`，重复一次 → 第二次仍跳转（已记录 2 次尝试）。
3. 第三次访问 `/?mock=unauth` → 不跳转，显示「登录跳转已暂停」+「重新尝试登录」按钮。
   点按钮会清空 `sessionStorage` 计数并再次跳转。
4. 清空计数：DevTools → Application → Session Storage 删除 `azurekiln-admin.loginAttempts`，
   或访问 `/?mock=admin`（`me` 返回 200 时会调用 `clearAttempts()`）。

### `?error=` 分支（前端直接消费，不经接口）

`http://127.0.0.1:4173/?error=<code>` —— 任一 code 都会显示「登录失败」+ 错误代码；
已在 `ERROR_HINTS` 中的 code 追加对应的中文提示，其余显示「请检查服务端配置后重试」。
建议覆盖：

`invalid_client_credentials`、`token_exchange_failed`、`pkce_verifier_invalid`、
`invalid_redirect_uri`、`invalid_scope`、`insecure_cookie_config`、`invalid_state`、
`missing_code`、`session_save_failed`、`some_unknown_code`。

注意：前端在显示后会 `history.replaceState({}, '', '/')`，即地址栏的 `?error=` 会被抹掉，
**刷新页面不会保留**；需要复现就重新访问带参数的 URL。

### 保存失败（`PUT /api/admin/content/:key`）

先进入 `/?mock=admin`，再在页面里点保存前把 URL 换成对应场景（或直接带着场景打开再编辑保存）：

| URL | 状态码 | 前端应显示 |
|-----|--------|-----------|
| `/?mock=save400` | 400 | `保存失败：（harness 注入）缺少必填字符串字段` |
| `/?mock=save403` | 403 | `保存失败：没有管理员权限，无法保存。` |
| `/?mock=save500` | 500 | `保存失败：服务器内部错误` |
| `/?mock=save502` | 502 | `保存失败：无法连接 AzureKiln SSO 校验登录态。` |
| `/?mock=slow` | 延时 2.5s | 保存按钮显示「保存中…」并 disabled |

成功路径：`/?mock=admin`，保存后显示 `已保存 ✓`，4 秒后自动清空；
`http://127.0.0.1:4173/__qa/state` 的 `saved` 字段可确认写入内容。

## 手工验收清单（对应 PRD AC）

| AC | 怎么验 |
|----|--------|
| AC1 | `?mock=admin`：侧边栏恰好 7 项（顶部导航/社交媒体/我的应用软件/技术驱动/公告栏/友情链接/关于本站），逐个点击切换内容 |
| AC2 | 桌面折叠/展开有动画；刷新后保持；375px 下抽屉 + 遮罩，Esc 可关 |
| AC3 | 右上角头像 + 姓名 + 管理员徽章；菜单里「退出登录」→ `POST /api/admin/logout` 后跳 `/`（harness 会 200，跳转 `/` 后仍进 admin，属预期，接口调用可在 Network 面板确认） |
| AC4 | 侧边栏无用户/会话卡片、无页脚；标题只出现一次；无上下叠线 |
| AC5 | 源码 grep：`rounded-2xl` / `rounded-3xl` 应为 0 |
| AC6 | 颜色 `#005ab7` / `#515f74` / `#f7f9fb` 未变 |
| AC7 | 逐个 gate 场景对照真实文案；`<script>` 逻辑与基线 diff 一致 |
| AC8 | 添加/删除/上移/下移/改段落/保存成功与失败；切换 section 后未保存的编辑仍在 `model` 里 |
| AC9 | `npm run check`；页面 console 无报错（Tailwind CDN 的 production warning 不算） |
| AC10 | `git log --oneline` 每个逻辑改动一个 Conventional Commit |

## 浏览器自动化（可选）

`npx playwright` 可用时可直接截图对照桌面 1440 与移动 375：

```powershell
npx --yes playwright@1.47.0 screenshot --viewport-size="1440,900" --wait-for-timeout=2500 "http://127.0.0.1:4173/?mock=admin" qa-desktop.png
npx --yes playwright@1.47.0 screenshot --viewport-size="375,812" --wait-for-timeout=2500 "http://127.0.0.1:4173/?mock=admin" qa-mobile.png
```

截图属于临时产物，不要提交（放在仓库外或删除）。

## 已知限制

- 内容只存在进程内存里，重启 harness 就回到 `config/default-content.js` 的默认值。
- 不模拟真实 session cookie，`requireAdmin` 的 SSO userinfo 调用被完全绕过。
- `rounded-*` 类由 Tailwind CDN 运行时生成，离线（无外网）时页面样式会缺失，
  这类情况下只能对比 DOM 结构，不能做视觉验收。
