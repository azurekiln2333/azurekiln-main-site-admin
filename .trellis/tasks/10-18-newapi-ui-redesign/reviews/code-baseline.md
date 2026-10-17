# Code baseline: behavior contract of `public/admin.html` (pre-redesign)

Source: `public/admin.html` at `f2ff740` (HEAD before any UI redesign commit).
Purpose: this file is the checklist every implementation diff is reviewed against (implement.md step 3, PRD R12/R13 + AC7/AC8).
Anything listed here that changes semantics = `needs-fix`; visual-only changes are governed by PRD R8–R11 and `reviews/code-review.md`.

## 1. Document head (must stay)
- `lang="zh-CN"`, `<title>AzureKilnSite 内容管理</title>`.
- Material Symbols Outlined stylesheet (`wght,FILL@100..700,0..1`).
- Tailwind CDN + Vue 3.4.21 global prod build (no build step, no new deps).
- `tailwind.config` extends colors: `primary #005ab7`, `on-primary #ffffff`, `secondary #515f74`.
- `<style>`: `.material-symbols-outlined` font-variation-settings; `[v-cloak]{display:none}`.
- `<body class="bg-[#f7f9fb] ...">` — page background `#f7f9fb` must survive (PRD R8).
- `#app` carries `v-cloak` (no flash of raw template).

## 2. Constants and helpers in `<script>` (must not change semantics)
| Symbol | Contract |
|---|---|
| `LOGIN_GUARD_KEY` | `'azurekiln-admin.loginAttempts'` (sessionStorage key, exact string — changing it invalidates existing users' guard state) |
| `LOGIN_GUARD_WINDOW` | `20000` ms |
| `LOGIN_GUARD_MAX` | `2` |
| `ERROR_HINTS` | object with exactly these keys, wording unchanged: `invalid_client_credentials`, `token_exchange_failed`, `pkce_verifier_invalid`, `invalid_redirect_uri`, `invalid_scope`, `insecure_cookie_config`, `invalid_state`, `missing_code`, `session_save_failed` |
| `readAttempts()` | reads sessionStorage key, `JSON.parse`, keeps only entries with `now - ts < LOGIN_GUARD_WINDOW`; any throw (privacy mode / bad JSON) → `[]` |
| `clearAttempts()` | `sessionStorage.removeItem(LOGIN_GUARD_KEY)` inside try/catch that swallows errors |
| `const { createApp } = Vue;` | mount is `createApp({...}).mount('#app')` |

## 3. `data()` contract
- `defs` — exactly 7 keys with these titles/fields (order matters, it drives the nav + save label):
  1. `header_nav` / 顶部导航 / fields: `label` 显示名称; `type` select 类型 → options `home`=页内 - 首页标签, `nav`=页内 - 导航标签, `link`=链接（站内/外跳）; `href` 链接地址（类型为链接时必填）, `full:true`, placeholder `/blog`
  2. `socials` / 社交媒体 / `icon` 图标 (Material Symbols), `label` 名称, `href` 链接
  3. `softwares` / 我的应用软件 / `icon`, `title` 名称, `theme` select 卡片配色 → `primary`=主色, `inverse-surface`=深色, `href`
  4. `tech_supports` / 技术驱动 / `icon`, `title` 名称, `subtitle` 副标题, `href`
  5. `site_notice` / 公告栏 / `text` 公告内容 (`full:true`), `href` 链接（可选，/ 或 https:// 开头）(`full:true`, placeholder `/blog`)
  6. `friends` / 友情链接 / `name` 站点名称, `href` 链接, `desc` 描述（可选）, `avatar` 头像图标 URL（可选）
  7. `about_paragraphs` / 关于本站 / `paragraphs: true`
- `active: 'header_nav'` (initial section).
- `model: {}` (filled from `/api/content`), `me: null`, `gate: false`, `gateTitle: ''`, `gateText: ''`, `loginUrl: '/oauth/login'`, `loopGuard: false`, `loaded: false`, `saving: false`, `message: { ok: true, text: '' }`.
- No state may be initialized from `localStorage` in a way that can throw (PRD R3: try/catch).

## 4. `mounted()` branch order and side effects (exact)
1. Read `?error=` via `URLSearchParams(window.location.search)`.
   - if present: `gateTitle='登录失败'`, `gateText = '错误代码：' + code + (ERROR_HINTS[code] ? '。'+hint : '。请检查服务端配置后重试。')`, `gate=true`, `loopGuard = readAttempts().length >= LOGIN_GUARD_MAX`, `history.replaceState({}, '', '/')`, **return** (no `/api/admin/me` call).
2. `GET /api/admin/me` with `credentials: 'include'`.
   - `ok` → `me = body.user`, then `clearAttempts()`.
   - `403` → `gateTitle='需要管理员权限'`, `gateText = body.error_description || '当前账号不是管理员，请使用管理员账号登录后重试。'`, `gate=true`, return.
   - `502` → `gateTitle='SSO 暂时不可用'`, `gateText = (body.error_description || '无法连接 AzureKiln SSO 校验登录态。') + ' 请确认 SSO 服务已启动、SSO_BASE_URL 配置正确后刷新重试。'`, `gate=true`, return. **Must never redirect to login** (loop prevention).
   - `401` → if `readAttempts().length >= LOGIN_GUARD_MAX`: `gateTitle='登录跳转已暂停'`, fixed long `gateText` (检测到登录反复失败…请检查后点击下方按钮重试。), `gate=true`, `loopGuard=true`, `history.replaceState({}, '', '/')`, return. Else push `Date.now()` into attempts, persist (try/catch ignore), `window.location.href = '/oauth/login'`, return.
   - any other status → `gateTitle='后台暂时不可用'`, `gateText = '服务返回 HTTP ' + status + '，请稍后刷新重试。'`, `gate=true`, return.
3. Only on `meResp.ok`: `GET /api/content` → `model = deep copy of body.sections` (`JSON.parse(JSON.stringify(...))`), `loaded = true`.
4. Any thrown error → `message = { ok:false, text: '加载失败：' + error.message }`, `loaded = true` (page still renders, no gate).

## 5. Methods (behavior must be identical)
| Method | Contract |
|---|---|
| `retryLogin()` | `clearAttempts()`, `loopGuard=false`, `location.href='/oauth/login'` |
| `addItem(key)` | push object with one key per `defs[key].fields`; select fields default to `options[0].v`, others `''` |
| `addParagraph(key)` | `model[key].push('')` |
| `removeItem(key,index)` | `splice(index,1)` (no confirm dialog today) |
| `move(key,index,delta)` | swap with `index+delta`; no-op when target out of range |
| `save()` | `saving=true`; reset `message={ok:true,text:''}`; `PUT /api/admin/content/<active>` with `Content-Type: application/json`, `credentials:'include'`, body `{ value: model[active] }`; parse json with `.catch(()=>({}))`; on `!resp.ok` throw `new Error(body.error_description || 'HTTP '+status)`; success → `message={ok:true,text:'已保存 ✓'}`; failure → `message={ok:false,text:'保存失败：'+msg}`; finally `saving=false` and `setTimeout(4000)` reset to `{ok:true,text:''}` |

Additive UI-only methods (`logout()`, `toggleSidebar()`, Esc/outside-click handlers, localStorage persistence) are allowed by design.md, but must not replace or reorder the above.

## 6. UI strings that must survive verbatim
- Brand: `AzureKilnSite`; page badge: `内容管理`.
- Admin badge: `管理员` (rendered only when `me.isAdmin`).
- Fallback avatar letter: first char of `me.name || me.username || '?'`; `<img v-if="me.avatar">` with `alt=""`.
- User display name: `me.name || me.username`.
- Page heading: `站点内容`; hint: `修改保存后，主站首页约 5 分钟内更新（内容接口带缓存）。`
- Array editor: item label `条目 {{index+1}}`; add button `+ 添加条目`; move/delete via `↑` `↓` `✕`. `header_nav` type explainer paragraph text unchanged (类型说明：「页内-首页 / 导航」… 如 article、forum、cloud_download).
- Paragraph editor: `段落 {{index+1}}`, add button `+ 添加段落`.
- Save bar: message slot renders `message.text` (green when `ok`, red otherwise), button label `保存中…` while saving else `保存「<section title>」`.
- Loading: `加载中…`.
- Gate buttons: `前往登录` (anchor, `:href="loginUrl"`, shown when `!loopGuard`) / `重新尝试登录` (button, `@click="retryLogin"`, shown when `loopGuard`).
- Gate sub-hints: `登录后回到本页刷新即可` (`!loopGuard`) / `已自动停止跳转，避免无限循环` (`loopGuard`).
- Gate titles: `登录失败`, `需要管理员权限`, `SSO 暂时不可用`, `登录跳转已暂停`, `后台暂时不可用`.

## 7. Template structure that must logically survive
- Gate card renders **without** the authenticated shell (sidebar/header) — PRD R7. Card is centered, uses `lock` icon.
- Editor renders only when `loaded`; loading text otherwise.
- Section switching does **not** reset `model` (unsaved edits of other sections are kept) — PRD R13.
- Save bar is sticky to the viewport bottom while scrolling (today `sticky bottom-6`); PRD R6 keeps "sticky save bar".
- Save operates on `active` section only.
- `move` buttons disabled at boundaries (`index === 0`, `index === model[active].length - 1`).

## 8. Elements the redesign is *required* to change (not regressions)
- Remove: top-bar duplicate of section nav (pill tab row is replaced by sidebar nav per PRD R2), sidebar/footer/session/user cards, `AzureKiln · 管理控制台`-style footer (PRD constraint 6).
- Radii: no `rounded-2xl`/`rounded-3xl` (PRD R9/AC5).
- User block moves to header top-right with a dropdown containing `退出登录` (PRD R5). `退出登录` must call `POST /api/admin/logout` (`credentials:'include'`) then `clearAttempts()` and `location.href='/'`.
- Section title must appear once (header breadcrumb OR page `<h1>`), never both with identical text (PRD R5/AC4).
- `↑ ↓ ✕` controls should gain `aria-label`/`title`; icon-only buttons need `aria-label` (PRD R11).

## 9. Network endpoints touched (no additions allowed)
`GET /api/admin/me`, `GET /api/content`, `PUT /api/admin/content/:key`, `POST /api/admin/logout` (new, whitelisted in PRD), `GET /oauth/login` (via `loginUrl`), `GET /oauth/logout` (allowed). No other fetch/XHR permitted.

## 10. Review procedure per impl commit
1. `git show <sha> -- public/admin.html`, diff the `<script>` block first; every changed line must be classified additive-UI or listed as required change in §8.
2. Check each §6 string still present (grep).
3. Check no `rounded-2xl|rounded-3xl` remains, no new CDN/dependency, no backend file touched, `public/` is the only product file.
4. Record PASS/FAIL per item in `reviews/code-review.md`, then set STATUS.md state.
