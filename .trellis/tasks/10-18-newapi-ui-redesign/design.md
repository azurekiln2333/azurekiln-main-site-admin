# Design: Admin UI redesign after New API

## Boundaries
- Single file `public/admin.html`. Same CDN stack: Tailwind CDN, Vue 3.4.21 global build, Material Symbols. No build step, no new dependencies.
- The `<script>` block's existing logic (login guard, ERROR_HINTS, mounted() branches, item/paragraph methods, save) is preserved. Only additive UI state/methods are allowed (e.g. `sidebarCollapsed`, `mobileNavOpen`, `userMenuOpen`, `logout()`, section icon map, Esc/outside-click handlers).
- Backend untouched.

## Tokens (in `tailwind.config` + a small `<style>` block)
- Colors unchanged: `primary #005ab7`, `on-primary #ffffff`, `secondary #515f74`, page bg `#f7f9fb`, surfaces white, borders `slate-200`.
- Radius: CSS var `--radius: 0.5rem`; Tailwind `borderRadius` extend: `sm: calc(var(--radius) - 4px)`, `md: calc(var(--radius) - 2px)`, `lg: var(--radius)`, `xl: calc(var(--radius) + 4px)` (same formula New API/shadcn uses). Cards/panels `rounded-lg`, inputs/buttons `rounded-md`, badges `rounded-full`.

## Shell structure
```
<div v-if="gate">  centered gate card (no shell)
<div v-else class="flex min-h-screen">
  <aside>  sidebar: brand row + nav (7 items from defs) ; width 16rem <-> 4rem, transition-[width] 200ms
  <div flex-1 min-w-0>
    <header sticky h-14 border-b>  [toggle] [section title]  ......  [avatar name badge ▾ -> 退出登录]
    <main>  page heading + hint, editor card, sticky save bar
```
- Loading state (`!loaded`) renders inside the shell main area (header still shows user once `me` is set).
- Mobile: `<aside>` is `fixed` translate-x drawer + overlay; desktop is static/sticky full-height.
- Section title: shown in the header breadcrumb only, OR as the page `<h1>` only — implementer picks one, never both with identical text. The save button label keeps `保存「…」`.
- Icons per section (suggested): header_nav `menu`, socials `share`, softwares `apps`, tech_supports `bolt`, site_notice `campaign`, friends `link`, about_paragraphs `info`.

## Logout
`POST /api/admin/logout` with `credentials: 'include'`, then `clearAttempts()` and `window.location.href = '/'`. Since `/` then hits `/api/admin/me` → 401 → normal login redirect, this matches the existing flow.

## Compatibility / rollback
- Every step is a separate commit; rollback = `git revert <sha>` of the offending step.
