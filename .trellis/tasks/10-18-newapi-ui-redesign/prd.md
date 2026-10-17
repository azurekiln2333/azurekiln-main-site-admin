# Admin UI redesign after New API

## Source request (user, 2026-10-18)

把本项目前端 UI 照着 New API 改：根据原有的系统布局，照着 New API 改 UI、改布局。色调保持和原系统一样。

Carried-over constraints from the user's brief:

1. 圆角弧度改小：按 New API 主题圆角 "0.5" 档（`--radius: 0.5rem`）或 MD3 标准圆角，不要大圆角。
2. 不要改崩原来的任何界面和功能。
3. 不要出现重复元素、重复标题。
4. 布局参考 New API：头像 / 账号 / 退出挪到右上角。
5. 侧边栏展开收起要有动画（参考 New API）。
6. 不要侧边栏底部的"管理员会话"卡片、"管理工作区 / 管理员"卡片、主体底部的"AzureKiln · 管理控制台"之类页脚。
7. 每完成一个改动立即 `git commit`，使用 Conventional Commits（如 `feat(ui): ...`、`style(ui): ...`、`fix(ui): ...`、`chore(trellis): ...`）。

## Scope

- Only `public/admin.html` (single-page Vue 3 + Tailwind CDN app). Extra static files under `public/` are allowed only if justified in `design.md`.
- Backend (`server.js`, `services/`, `db/`, `models/`, `config/`, `scripts/`) is out of scope and must not change. The UI uses existing endpoints only:
  `GET /api/admin/me`, `GET /api/content`, `PUT /api/admin/content/:key`, `POST /api/admin/logout`, `GET /oauth/login`, `GET /oauth/logout`.
- No new features beyond the redesign (no token management, no new pages without backing APIs).

## Reference

- New API web frontend: `D:\My2KProjects\new-api\web\src` (layout: `components/layout/components/{authenticated-layout,app-sidebar,app-header,header,main}.tsx`; theme radius options: `components/config-drawer.tsx` line ~391, value `md` = `0.5rem`).
- A previously accepted New API-style rewrite (different project, React): `D:\My2KProjects\codebuddy2api-ui_template` (commit `342171c`). Use it as reference only, and avoid its known defects listed above (large radii, duplicate lines/bars, decorative sidebar cards, footers, no sidebar animation).
- Reference repos are read-only. Do not modify them.

## Requirements

### Layout (authenticated, admin)
- R1. App shell like New API: fixed left sidebar + top header + scrollable main content.
- R2. Sidebar: brand (AzureKilnSite) at top; one nav item per content section in `defs` (顶部导航、社交媒体、我的应用软件、技术驱动、公告栏、友情链接、关于本站), each with a Material Symbols icon. Active item is highlighted in primary color. Nothing else in the sidebar (no user card, no session card, no footer).
- R3. Sidebar collapse/expand toggle with a smooth animated transition (width + label fade, ~200ms, like New API). Collapsed = icon rail with tooltips/`title`. State persisted in `localStorage` (wrapped in try/catch).
- R4. Mobile (< md): sidebar becomes an off-canvas drawer with overlay, opened from a header button. No horizontal scrolling at 375px.
- R5. Header: left = sidebar toggle + current section title (breadcrumb style is fine); right = avatar + name + 管理员 badge with a dropdown menu containing 退出登录 (calls `POST /api/admin/logout`, then navigates to `/`). The section title appears once on the page (header or page heading, not both with the same text).
- R6. Main: one page heading per section with the existing hint text (修改保存后，主站首页约 5 分钟内更新…), then the editor card, then the sticky save bar. No footer.

### Unauthenticated / error gate
- R7. Gate states (登录失败、需要管理员权限、SSO 暂时不可用、登录跳转已暂停、后台暂时不可用) render as a centered card without the sidebar shell, keeping every current text, button, and the login-loop guard behavior.

### Visual
- R8. Keep the original palette: primary `#005ab7`, secondary `#515f74`, background `#f7f9fb`, white surfaces, slate borders.
- R9. Radius scale based on `--radius: 0.5rem` (sm ≈ 4px, md ≈ 6px, lg = 8px, xl ≈ 12px max). Remove `rounded-3xl` / `rounded-2xl` usages; pills only where New API uses them (badges).
- R10. New API-like density: thin single borders, subtle shadows, consistent spacing. No double borders/lines stacked on the same edge.
- R11. Accessibility: icon-only buttons have `aria-label`; visible focus rings; dropdown and drawer are keyboard-closable (Esc).

### Behavior preservation (must not regress)
- R12. All logic in the current `<script>` keeps working unchanged: login guard (`LOGIN_GUARD_*`, `readAttempts`, `clearAttempts`), `ERROR_HINTS`, `?error=` handling, 401/403/502/other branches, content load, add/remove/move item, add paragraph, save per section with success/failure message.
- R13. Section switching keeps unsaved edits in `model` (same as today).

## Acceptance criteria

- [ ] AC1. Admin view shows sidebar + header + main; sidebar lists exactly the 7 sections and switching works.
- [ ] AC2. Collapse/expand is animated, persists across reload, and works on desktop; mobile drawer opens/closes with overlay and Esc.
- [ ] AC3. Avatar/name/admin badge sit top-right; dropdown 退出登录 logs out via `POST /api/admin/logout` and returns to `/`.
- [ ] AC4. No sidebar footer/user/session cards, no page footer, no duplicated titles, no stacked double lines.
- [ ] AC5. No `rounded-2xl`/`rounded-3xl` remain; radii follow the 0.5rem scale.
- [ ] AC6. Colors unchanged from the original palette.
- [ ] AC7. All gate states and the login-loop guard behave exactly as before (verified by code diff review of the script section).
- [ ] AC8. Edit/add/move/remove/save flows behave as before.
- [ ] AC9. `npm run check` passes; page renders without console errors (served via a static/mock harness if MySQL/SSO are unavailable).
- [ ] AC10. Each logical change is its own Conventional Commit on `main`; nothing pushed.
