# Implement plan: Admin UI redesign after New API

## Team (4 pi agents in herdr workspace w1K)

| Pane | Role | Writes | Never writes |
|------|------|--------|--------------|
| w1K:p2 | pi-research → later visual-parity reviewer | `research/*.md`, `reviews/visual-*.md` | `public/**` |
| w1K:p3 | pi-impl (sole implementer) | `public/admin.html` | review files of others |
| w1K:p4 | pi-check (code/regression reviewer) | `reviews/code-*.md` | `public/**` |
| w1K:p5 | pi-qa (harness + browser QA, spec update at end) | `qa/**`, `reviews/qa-*.md`, `.trellis/spec/frontend/*.md` (final step only) | `public/**` |

All paths above are relative to `.trellis/tasks/10-18-newapi-ui-redesign/` except `public/` and `.trellis/spec/`.

Rules for everyone:
- Read `prd.md`, `design.md`, this file first. Stay inside the scope; no backend changes; reference repos are read-only.
- Only pi-impl edits `public/admin.html`. Reviewers report findings in their review files; pi-impl fixes them.
- Coordination board: `STATUS.md` in this task dir. Append one line per event: `HH:MM <role> <state> <note>` (state: started / done / blocked / needs-fix / approved).
- Commit immediately after each logical change, Conventional Commits, stage only your own files (`git add <paths>`, never `git add .`), no `--amend`, no push, no `--no-verify`. If `git` reports `index.lock`, wait a few seconds and retry.
- Commit trailer: none required.

## Steps

1. [pi-research] Study New API layout (`D:\My2KProjects\new-api\web\src\components\layout\components\*`, `components\config-drawer.tsx`, `components\ui\sidebar.tsx` if present, global CSS). Write `research/newapi-layout.md`: sidebar expanded/collapsed widths, transition properties & durations, header height & contents, nav item sizes/active style, spacing, border/shadow usage, radius scale at 0.5rem, user dropdown structure. Also list the known defects of `D:\My2KProjects\codebuddy2api-ui_template` to avoid. Commit: `docs(trellis): add new api layout research`.
   - In parallel [pi-qa] build a local preview harness in `qa/` (e.g. `qa/preview-server.js`, plain Node `http` or express already in deps) that serves `public/admin.html` and mocks `/api/admin/me` (admin user), `/api/content` (sections from `config/default-content.js`), `PUT /api/admin/content/:key`, `POST /api/admin/logout`, plus a switch to simulate 401/403/502 and `?error=`. Write `qa/README.md` with run instructions. Commit: `test(qa): add admin ui preview harness`.
   - In parallel [pi-check] snapshot the baseline: write `reviews/code-baseline.md` listing every behavior in the current `<script>` and template that must survive (R12/R13, gate texts, button labels). Commit: `docs(trellis): record admin ui behavior baseline`.
2. [pi-impl] Wait for `research/newapi-layout.md` (check STATUS.md). Then implement in separate commits:
   a. `style(ui): adopt 0.5rem radius scale and design tokens`
   b. `feat(ui): add new api style sidebar shell and header`
   c. `feat(ui): animate sidebar collapse and add mobile drawer`
   d. `feat(ui): move user menu with logout to header right`
   e. `refactor(ui): remove duplicate titles and stacked borders`
   Run `npm run check` before each commit. Mark each commit in STATUS.md.
3. [pi-check] After each impl commit: review the diff against `reviews/code-baseline.md` and PRD; append findings to `reviews/code-review.md` (severity, line, fix). Mark `needs-fix` or `approved` in STATUS.md.
4. [pi-research] After step 2e: compare result vs New API visually/structurally, write `reviews/visual-review.md`.
5. [pi-qa] After step 2e: run harness, test desktop (1440px) and mobile (375px), all gate states, collapse persistence, logout, add/move/remove/save. Screenshots optional (Playwright if available via npx, otherwise manual reasoning from DOM). Write `reviews/qa-report.md` mapped to AC1–AC10.
6. [pi-impl] Fix all `needs-fix` findings, one commit per fix group: `fix(ui): ...`. Reviewers re-verify and mark `approved`.
7. [pi-qa] When all three reviewers approve: update `.trellis/spec/frontend/` with the conventions established (tokens, radius scale, shell layout, single-file rule) — commit `docs(spec): record admin ui conventions`. Then append `ALL DONE` to STATUS.md.

## Validation commands
- `npm run check`
- `node .trellis/tasks/10-18-newapi-ui-redesign/qa/preview-server.js` (port documented in qa/README.md)

## Rollback
- `git revert <sha>` per step commit.
