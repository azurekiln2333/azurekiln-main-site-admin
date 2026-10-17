# Research: New API layout conventions (for the admin UI redesign)

Step 1 deliverable of `implement.md`. Source of truth: `D:\My2KProjects\new-api\web\src` (read-only).
Covers: sidebar widths/collapse motion, header, nav item metrics, active style, spacing, borders/shadows,
radius scale at `0.5rem`, user dropdown structure — plus the concrete defects of
`D:\My2KProjects\codebuddy2api-ui_template` that this redesign must not copy.

Measurements are taken from the New API source; where a value is theme-derived the formula is given
so the implementer can map it onto `public/admin.html` (Tailwind CDN, no build step).

---

## 1. App shell skeleton

`components/layout/components/authenticated-layout.tsx`

```
SidebarProvider (flex-col, --sidebar-width, --sidebar-width-icon)
├── AppHeader            sticky top-0, height var(--app-header-height)
└── div.flex.min-h-0.w-full.flex-1
    ├── AppSidebar       desktop: fixed column under the header; mobile: Sheet drawer
    └── SidebarInset     h-[calc(100svh - var(--app-header-height))], overflow-hidden
```

Key structural facts:

| Aspect | New API value | Note |
|---|---|---|
| Shell direction | **Header on top, sidebar starts *below* the header** | The header is full-bleed across the viewport; the sidebar is `fixed top-[var(--app-header-height)] bottom-0` |
| Header height | `--app-header-height: 3rem` (48px) | `theme.css` `:root`; used in `calc(100svh - var(--app-header-height))` |
| Sidebar state var | `data-state="expanded" \| "collapsed"` on the sidebar wrapper | All collapsed styling is driven by `group-data-[collapsible=icon]` variants, not by JS branching |
| Collapse persistence | Cookie `sidebar_state`, `path=/`, `max-age=604800` (7 days); default open unless value is `'false'` | `localStorage` with try/catch is an acceptable equivalent for our single-file app |
| Keyboard shortcut | `Ctrl/Cmd + B` toggles | `SidebarProvider.handleKeyDown` |

> Decision for our app: keep `header` at the top spanning the full width and the sidebar below it
> (`h-14` = 56px is a fine stand-in for 48px, or use `h-12` for tighter New API parity). Either is
> compatible with `design.md`, which already draws `aside` + `div. flex-1` beside it. **If the shell
> uses header-on-top, do not also render a second full-width bar inside main.**

---

## 2. Sidebar

### 2.1 Widths (`components/ui/sidebar.tsx`)

```ts
const SIDEBAR_WIDTH        = '13rem'   // 208px  – desktop expanded
const SIDEBAR_WIDTH_MOBILE = '17rem'   // 272px  – mobile drawer
const SIDEBAR_WIDTH_ICON   = '2.75rem' // 44px   – desktop collapsed icon rail
```

Both the *gap* element and the *container* animate width; the content column is never shifted by JS.

### 2.2 Collapse animation

```txt
gap:       relative w-(--sidebar-width) transition-[width] duration-200 ease-linear
container: fixed top-[var(--app-header-height,0px)] bottom-0
           w-(--sidebar-width)
           transition-[left,right,width] duration-200 ease-linear
           group-data-[collapsible=icon]:w-(--sidebar-width-icon)
```

- **Duration: 200ms, easing: `ease-linear`** for the geometry.
- Opacity/label hiding is a *separate, coordinated* transition:
  `SidebarGroupLabel` uses `transition-[margin,opacity] duration-200 ease-linear` with
  `group-data-[collapsible=icon]:opacity-0 group-data-[collapsible=icon]:-mt-8 group-data-[collapsible=icon]:pointer-events-none`.
  → the label is *faded + pulled up*, not `display:none`d, so the motion is smooth.
- `SidebarMenuButton` uses `transition-[width,height,padding]` and snaps to `size-8! p-2!` when collapsed.
- Nav section slide (view change) uses `MOTION_TRANSITION.fast` (framer-motion) — not needed for us.
- Extra affordances: `SidebarRail` (8px invisible rail on the border, `cursor-w-resize`, toggles on click)
  and `SidebarTrigger` (ghost `size-8` button with icon + `sr-only` label "Toggle Sidebar").
- No `prefers-reduced-motion` guard on the CSS transitions; `useReducedMotion()` only gates the
  framer-motion slide. For our app a `motion-reduce:transition-none` on the transition classes is a
  cheap, safe accessibility improvement.

**Portable recipe for Tailwind CDN:**

```html
<aside class="w-64 motion-reduce:transition-none transition-[width] duration-200 ease-linear
              data-[collapsed=true]:w-11 ...">
  <span class="truncate transition-opacity duration-200 data-[collapsed=true]:opacity-0">顶部导航</span>
```
(use `w-52`/208px if exact parity is wanted; `w-64`/256px is acceptable for CJK labels —
`我的应用软件`, `技术驱动` are long. Prefer `w-56`–`w-60` and `whitespace-nowrap`.)

### 2.3 Sidebar internals

- `SidebarHeader` — `flex flex-col gap-2 p-2`; `SidebarViewHeader` adds `border-b border-sidebar-border px-2 py-2`.
- `SidebarContent` — `flex min-h-0 flex-1 flex-col gap-0 overflow-auto no-scrollbar` + `py-2`.
- `SidebarGroup` — `relative flex w-full min-w-0 flex-col p-2` (nav groups use `px-2 py-1`).
- `SidebarGroupLabel` — `h-8 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70`,
  overridden by `NavGroup` to `text-[11px] font-medium tracking-wider uppercase`.
- `SidebarMenu` — `flex w-full min-w-0 flex-col gap-1`; `SidebarMenuItem` — `relative`.
- **`SidebarFooter` exists but New API's authenticated shell does not use it for a user card** —
  identity lives in the header's `ProfileDropdown`. Brand lives in the *header* (`SystemBrand variant='inline'`),
  or as a `size='lg'` menu button inside `SidebarHeader` for the stacked variant.

### 2.4 Nav item metrics & active style

`SidebarMenuButton` (`cva` base + `variants.size.default`):

| Property | Value |
|---|---|
| Layout | `flex w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm` |
| Height (size `default`) | `h-8` (32px); `sm` = `h-7` (28px) text-xs; `lg` = `h-12` |
| Padding | `p-2` (8px all round) |
| Gap icon↔label | `gap-2` (8px) |
| Icon size | `[&_svg]:size-4` (16px) |
| Radius | `rounded-md` → `calc(var(--radius) * 0.8)`; at `--radius: 0.5rem` = **6.4px ≈ 6px** |
| Collapsed | `group-data-[collapsible=icon]:size-8! p-2!` → 32×32 square icon target |
| Label | `[&>span:last-child]:truncate`, plus `min-w-0 flex-1 truncate` in `NavGroup` |
| Transition | `transition-[width,height,padding]` |
| Hover | `hover:bg-muted hover:text-sidebar-foreground` |
| **Active** | `data-active:bg-sidebar-accent data-active:font-medium data-active:text-sidebar-accent-foreground` |
| Focus | `focus-visible:ring-2` (`ring-sidebar-ring`), `outline-hidden` |
| Collapsed tooltip | `Tooltip side='right' align='center'` but **only when `state === 'collapsed' && !isMobile`** |

Active colors (`styles/theme.css`, light):

```css
--sidebar:                 color-mix(in oklch, var(--foreground) 0.5%, var(--background)); /* ≈ page bg + 0.5% ink */
--sidebar-accent:          color-mix(in oklch, var(--primary) 12%, var(--background));      /* tinted chip  */
--sidebar-accent-foreground: oklch(0.579 0.196 255.909);                                    /* ≈ primary    */
--sidebar-border:          oklch(0.93 0 0);
--sidebar-ring:            oklch(0.58 0.2 250);
```

> **Important difference from our current UI:** New API's *active* nav item is a **soft primary tint
> chip with primary-colored text** (`primary/12` background + primary foreground) — *not* a solid
> primary fill. Our `public/admin.html` currently uses solid `bg-primary text-white` pills for the
> section switcher. `prd.md` R2 says "active item is highlighted in primary color", which both
> satisfy; matching New API means `bg-primary/10 text-primary font-medium`. Solid primary fill is
> acceptable for the *save button* only.

Sidebar surface: same tone as the page (`--sidebar` ≈ background), separated from content by a single
`border-r` (`group-data-[side=left]:border-r`). **No shadow on the sidebar.**

---

## 3. Header

`components/layout/components/header.tsx`

```txt
<header sticky top-0 z-40 h-[var(--app-header-height,3rem)] w-full shrink-0 bg-transparent>
  <div flex h-full items-center gap-1.5 px-2 sm:gap-2 sm:px-3>
    <SidebarTrigger variant='ghost' class='size-8' />   <!-- always leftmost -->
    {children}
```

`AppHeader` composition (`app-header.tsx`), left → right:

1. `SystemBrand variant='inline'` — logo 20×20 (`size-5`, `rounded-md`) + system name, as a
   `h-7 rounded-md px-1.5 text-sm font-medium` link with `hover:bg-accent`.
2. optional `leftContent`.
3. `ms-auto flex shrink-0 items-center gap-1 sm:gap-2` right cluster:
   `TopNav` (hidden below `lg`) · `Search` · `NotificationPopover` · `LanguageSwitcher` ·
   `ConfigDrawer` · `ProfileDropdown`.

Header details:

- Background is **transparent** over the page background; there is **no bottom border on the header
  itself** — separation comes from the sidebar `border-r` and the content card borders.
  (A single `border-b border-slate-200` is acceptable for us because the header sits above a
  scrolling region; **just don't stack header border + page-heading border + card border on the same edge**.)
- Vertical padding is on the inner row (`h-full`), not `py-*` on the header.
- Icon buttons are `size-8` (32px) ghosts with `rounded-md`/`rounded-lg`; `gap-1`–`gap-2`.
- Header actions are all `shrink-0`; the title area is the flexible one.

**Page title placement in New API:** the header carries brand + tools only; the *page* owns its `<h1>`
inside the content area. So for AC4/R5: put the section title in the page heading **once** (or in the
header breadcrumb and drop the page `<h1>`), never both with the same string.

---

## 4. Main content

`components/layout/components/main.tsx`

```txt
<main flex min-h-0 flex-1 flex-col overflow-hidden>
```

- `Main` is a flex column that owns scrolling; `Section`/`PageLayout` children do the padding.
- Two content widths: **fluid** (default) and **centered** (`@7xl/content:mx-auto w-full max-w-7xl`).
  Our editor is a form → centered `max-w-5xl`-ish is the right analogue (keep the current `max-w-5xl`).
- Content padding in New API pages is typically `p-2`–`p-6` with `gap-4` between cards; cards are
  `bg-card border border-border rounded-lg` (radius = `--radius` = 0.5rem at the `md` preset) with
  `shadow-xs`-class shadows (`shadow-sm` at most). Section titles inside content: `text-lg font-semibold`
  with a `text-sm text-muted-foreground` description underneath.
- Sticky action bars in New API are `bg-background/95 backdrop-blur` with `border-t` (single edge).

---

## 5. Radius scale

`components/config-drawer.tsx` (RADIUS_OPTIONS) offers `0 / 0.3 / 0.5 / 0.75 / 1.0` rem; the **`0.5`
option (`value: 'md'`) is the one the PRD asks for**. `styles/theme.css` then derives everything:

```css
--radius-sm:  calc(var(--radius) * 0.6);
--radius-md:  calc(var(--radius) * 0.8);
--radius-lg:  var(--radius);
--radius-xl:  calc(var(--radius) * 1.4);
--radius-2xl: calc(var(--radius) * 1.8);
--radius-3xl: calc(var(--radius) * 2.2);
--radius-4xl: calc(var(--radius) * 2.6);
```

Resolved at `--radius: 0.5rem` (8px):

| Token | Formula | px | Typical use in New API |
|---|---|---|---|
| `rounded-sm` | 0.6× | **4.8px (~4–5)** | badges-inline, tiny chips, skeleton |
| `rounded-md` | 0.8× | **6.4px (~6)** | menu items, sidebar buttons, icon buttons, inputs |
| `rounded-lg` | 1× | **8px** | cards, dropdown popup (`rounded-lg p-1 shadow-md ring-1`), buttons (`Button` base = `rounded-lg`), sidebar brand tile |
| `rounded-xl` | 1.4× | **11.2px (~12)** | inset/floating sidebar container and inset content panel only |
| `rounded-full` | — | — | avatars, dot indicators, `Badge` (`rounded-4xl`) |

Hard rules derived from this:

- Nothing larger than **12px**; PRD R9 forbids `rounded-2xl` (16px at 1rem base) / `rounded-3xl`
  (24px) / `rounded-4xl`. `Badge` is the *only* pill (`rounded-full`) alongside avatars/dots.
- Our current `public/admin.html` uses `rounded-3xl` on the gate card and both editor `<section>`s,
  `rounded-2xl` on item wrappers, add-buttons, textareas and the save bar, and `rounded-xl` on inputs /
  save button → **all of these must move to `rounded-lg` (cards, save bar) and `rounded-md` (inputs,
  icon buttons, item wrappers)**.
- With Tailwind CDN, express it via `tailwind.config.theme.extend.borderRadius` computed from a CSS var
  (see `design.md`), so `rounded-lg` really is 8px instead of Tailwind's default 0.5rem=8px —
  note Tailwind's *default* `rounded-lg` is already 8px, `rounded-md` 6px, `rounded-sm` 4px, which
  happens to match the 0.5rem scale almost exactly. Deriving from `calc(var(--radius) …)` keeps the
  intent explicit and survives a future `--radius` change.

---

## 6. User dropdown (header right)

`components/profile-dropdown.tsx`

```txt
DropdownMenu (modal={false})
├── DropdownMenuTrigger  Button variant='ghost' class='relative size-6 p-0'
│   └── Avatar size-6 → AvatarFallback 'font-semibold text-white text-[11px]' (colored initial)
└── DropdownMenuContent  align='end' sideOffset={8} class='w-56'
    ├── identity block: 'flex items-center gap-2 px-1.5 py-1.5'
    │   ├── Avatar size-8 + fallback text-xs
    │   └── name  'truncate text-sm font-medium'
    │       + role/group line 'text-muted-foreground text-xs' (+ '·' separator)
    ├── Separator
    ├── items (Profile / Security / Wallet / System Settings) — each icon size-4 + label
    ├── Separator
    └── DropdownMenuItem variant='destructive' (LogOut icon) → SignOutDialog
```

Menu surface metrics (`components/ui/dropdown-menu.tsx`):

```txt
DropdownMenuContent: 'z-50 w-(--anchor-width) min-w-32 overflow-y-auto rounded-lg p-1
                      shadow-md ring-1 ring-foreground/10 duration-100
                      data-open:animate-in fade-in-0 zoom-in-95 …'
DropdownMenuItem:    'flex items-center gap-1.5 rounded-md px-1.5 py-1 text-sm
                      focus:bg-accent focus:text-accent-foreground
                      data-[variant=destructive]:text-destructive
                      data-[variant=destructive]:focus:bg-destructive/10'
DropdownMenuLabel:   'px-1.5 py-1 text-xs font-medium text-muted-foreground'
DropdownMenuSeparator: 1px, `bg-border`-ish, `-mx-1`
```

Portable structure for our header (R5/AC3):

- Trigger = one button: `[avatar 24–28px] [name text-sm font-medium] [管理员 badge rounded-full bg-primary/10 text-primary] [▾]`,
  `aria-haspopup="menu"`, `aria-expanded`, `rounded-md`, `hover:bg-slate-100`, `focus-visible:ring-2`.
- Menu = `absolute right-0 mt-2 w-56 rounded-lg border border-slate-200 bg-white p-1 shadow-md` +
  identity block (`px-1.5 py-1.5`) + `border-t` separator + `退出登录` item styled
  `text-red-600 hover:bg-red-50` with the `logout` Material Symbol.
- Behavior: Esc closes, outside click closes, `role="menu"` / `role="menuitem"`, focus returns to trigger.
- New API confirms the logout flow with a dialog; our PRD R5 says the menu item logs out directly —
  follow the PRD (no extra confirmation step).

---

## 7. Mobile drawer

`Sidebar` with `isMobile` renders a `Sheet`:

- Width `--sidebar-width` = **17rem (272px)**, `p-0`, side `left`, `z-60`, its own close button hidden
  (`[&>button]:hidden`), `pointer-events-auto`.
- Overlay comes from the Sheet primitive (click-outside + Esc close).
- `SheetHeader` is `sr-only` (`Sidebar`/`Displays the mobile sidebar.`) → the drawer has **no visible
  duplicate title**.
- Opening is triggered from the same `SidebarTrigger` in the header (`toggleSidebar()` branches on `isMobile`).
- Nav items close the drawer on activation (`onClick={() => setOpenMobile(false)}`).
- Desktop sidebar is `hidden md:block`; mobile drawer replaces it entirely below `md`.

For us: `<aside>` becomes `fixed inset-y-0 left-0 z-50 w-64 -translate-x-full transition-transform duration-200 ease-linear md:static md:translate-x-0`
plus a `fixed inset-0 bg-slate-900/40` overlay (fade), Esc + overlay click close, `md:` breakpoint
matches New API's `768px`.

---

## 8. Spacing / border / shadow summary (single-edge discipline)

| Surface | New API | Rule for us |
|---|---|---|
| Sidebar ↔ content | 1px `border-r`, no shadow | `border-r border-slate-200` only |
| Header | **no** bottom border (transparent), height var | at most one `border-b`; never inside main too |
| Cards | `rounded-lg border border-border bg-card` + `shadow-xs/sm` | `rounded-lg border border-slate-200 bg-white` (+ optional `shadow-sm`) |
| Nested list rows | `rounded-md`, `bg-muted/40`-ish tint | `rounded-md border border-slate-200 bg-[#fafbfc]` — **avoid nesting two borders with different radii on the same edge** |
| Dropdown/popover | `rounded-lg p-1 shadow-md ring-1` | `rounded-lg p-1 shadow-md ring-1 ring-slate-200/70` |
| Save bar | sticky, `bg-background/95 backdrop-blur border-t` | current `sticky bottom-6 rounded-lg border bg-white shadow-md` is fine — keep **one** border |
| Section gaps | `gap-4` / `mb-6`–`mb-8` | keep `space-y-6`-ish; current `mb-8` is fine |

Icon metrics: `size-4` (16px) inside nav/menu items, `size-5` for brand mark, `size-8`/`size-7` for icon
buttons, `text-sm` (14px) labels, `text-xs` (12px) meta, `text-[11px]` group labels, `font-medium`
(not `font-black`/`font-extrabold`) for interactive labels. Headings are `font-semibold`/`font-medium` —
New API avoids `font-extrabold`/`font-black` in the shell. Our current `font-black` brand and
`font-extrabold` page title are heavier than New API; `font-semibold`–`font-bold` is closer.

---

## 9. Defects of `codebuddy2api-ui_template` (commit `342171c`) — do NOT copy

Verified against `src/App.tsx`, `src/ui.module.scss`, `src/theme.scss`, `src/components.tsx`.

| # | Defect | Evidence | What to do instead |
|---|---|---|---|
| D1 | **Large radii** — `--radius: 8px` is fine, but `--workspace-radius: calc(var(--radius) * 1.4)` = 11.2px and `--panel-radius: var(--radius)` used on every panel; the user reported "大圆角" | `theme.scss:38–44`, `ui.module.scss` panel radius | Use the 0.5rem scale: cards `rounded-lg` (8px) max, 12px only for a floating container |
| D2 | **Header carries brand + subtitle + session chip + sign-out button**, i.e. duplicate identity vs the sidebar/workspace title | `App.tsx:151–205` (`headerBrand` + `headerContext` + `.session` + signOut) | Header = toggle + one section title (left) / user menu (right) only |
| D3 | **Session chip (`● username`) in the header** in addition to a user identity elsewhere → duplicate element | `App.tsx:190–193`, `.session` dot | No session/status chip; identity appears once, in the dropdown trigger |
| D4 | **Decorative sidebar "workspace" block** with its own radius (`--workspace-radius`) — the ancestor of the "管理工作区 / 管理员" card we must not reproduce | `ui.module.scss:378` `border-radius: var(--workspace-radius)` on the workspace/nav card | Sidebar contains brand row + nav list only |
| D5 | **No animated label collapse** — sidebar width animates (180ms) but `.navText` only gets `transition: opacity`, and the toggle swaps icons (`expand`/`collapse`), so labels wrap/shift before fading; observed as a jumpy collapse | `App.tsx:99–110`, `ui.module.scss:293–355` | Animate `width` **and** label `opacity` with the same 200ms `ease-linear`; `whitespace-nowrap` + `overflow-hidden` on the row so text never reflows |
| D6 | **`padding-bottom: 8px` on `.app`** while `main` is `max-width: 1600px` centred → a stray bottom gap that reads as a footer band | `ui.module.scss:191–198`, `.workspace` | No bottom padding/footer on the shell |
| D7 | **No mobile Esc / keyboard contract on the drawer** (`Drawer` in `components.tsx` handles overlay click + close button; `aria-labelledby` present but no Esc handler found, no focus trap/restore) | `components.tsx:181–205` | Implement Esc close, overlay click close, `role="dialog"`/`aria-modal`, focus return to the trigger |
| D8 | **`aria-expanded`/`aria-controls` on the desktop toggle point to `workspace-navigation`, but the desktop `<aside>` renders without that id** (`id` only passed in the drawer branch) → broken ARIA wiring | `App.tsx:172–185`, `!mobile && <aside className={s.sidebar}>` | Give the real `<aside>` the `id` used by `aria-controls` |
| D9 | **Toggle button semantics overloaded** — same button is "open drawer" on mobile and "collapse" on desktop with three icons; no `title` on the drawer close path | `App.tsx:156–188` | One button with `aria-label` that matches the *current* action; on mobile use a separate hamburger in the header |
| D10 | **Font sizes drift** (`12px` body / `13px` form / `11px` group labels) with no shared scale, plus `font-size: 12px` overrides applied via `.header button` descendant selectors → unpredictable sizing | `ui.module.scss:271–273`, 31/34/62 | Stick to `text-xs` (12) / `text-sm` (14) / `text-base`, and set size on the element, not by ancestor selector |
| D11 | **Two stacked full-width bars** (page header bar + a `headerContext` divider `border-left`, and `workspace` panel edge) produce the "duplicate lines/bars" complaint | `ui.module.scss:259–265`, `.workspace:378` | One border per edge; pick *either* header border *or* panel border |
| D12 | **Brand repeated** (`brand` in header, brand mark icon, and page-level titles with the same text) | `App.tsx:177–186` | Brand text in the sidebar (or header) **once** |

---

## 10. Mapping checklist for `public/admin.html` (for pi-impl)

1. Shell: `flex min-h-screen` → `aside` (w-56/w-60 ↔ w-11 icon rail) + `div flex-1 min-w-0` containing a
   `sticky top-0 h-14` header and a scrollable `main`. Or header-on-top + sidebar below header (New API exact).
2. Sidebar: brand row (`AzureKilnSite`, `text-sm font-semibold`, brand `size-5` tile `rounded-md`) + 7 nav
   buttons (`h-8 rounded-md p-2 gap-2 text-sm`, icon `size-4`, label `truncate`), no footer, no user card.
3. Active nav: `bg-primary/10 text-primary font-medium` (New API), not solid fill.
4. Collapse: `transition-[width] duration-200 ease-linear` on the aside + `transition-opacity duration-200`
   on labels, `whitespace-nowrap overflow-hidden`, `title`+`aria-label` on each icon when collapsed,
   persisted in `localStorage('azurekiln-admin.sidebarCollapsed')` inside try/catch.
5. Header right: single user-menu button (avatar `size-6`/`size-7`, name `text-sm`, `管理员` `rounded-full`
   badge, chevron) → `w-56 rounded-lg border p-1 shadow-md` menu with identity block, separator, destructive
   `退出登录` (`text-red-600 hover:bg-red-50`, `logout` icon). Esc + outside-click close.
6. Main: page `<h1 class="text-lg font-semibold">` + hint `text-sm text-secondary` **once**, editor card
   `rounded-lg border border-slate-200 bg-white`, item wrappers `rounded-md`, inputs `rounded-md`,
   sticky save bar `rounded-lg` with a single border.
7. Global: delete every `rounded-2xl`/`rounded-3xl`; `rounded-full` only on avatars/badges.
8. Gate card: `max-w-md rounded-lg border bg-white p-8/p-10` centered, no shell — same 5 texts and both
   button branches (`前往登录` / `重新尝试登录`).
9. Every icon-only button gets `aria-label` + `title`; visible `focus-visible:ring-2`; Esc closes menu
   and drawer; no duplicate heading text between header and page.
