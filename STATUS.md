# Foreman — Status

**Updated:** 2026-08-29
**Branch:** `feat/foreman-shell-and-brand`
**Phase:** Plans 1 and 2 complete. Next is Plan 3, the ticket modal.

## Where the project stands

Architecture is settled and audited. Foreman is a private Nimbalyst extension,
not a fork. The decision rests on a real audit of nimbalyst/nimbalyst @ v0.33.1,
recorded as amendments A1–A9 in `docs/spec/foreman-rev2.md`.

Plans 1 and 2 are done. Foreman loads as a real extension, owns its content area,
and now renders tickets read from `.foreman/` on disk through its own backend
module. Auto-advance works: a ticket whose BA output asserts completeness with no
open questions moves to Dev on its own and is stamped `PASS auto`, visibly
distinct from a pass you granted. Next is Plan 3, the ticket modal.

## Plans

| # | Plan | State |
|---|---|---|
| 1 | Shell and brand layer | **complete** |
| 2 | The store: backend module, `.foreman/`, tool contract, gate decision | **complete** |
| 3 | The gate: ticket modal, answers, recall, intake | designed, not started |
| 4 | The three roles (BA / Engineer / QA) as native subagents | not started |
| 5 | Session spawning, worktree per ticket | not started |
| 6 | The QA loop | not started |

Design for plans 2 and 3: `docs/superpowers/specs/2026-08-29-foreman-store-and-design-gate-design.md`
Plan 2: `docs/superpowers/plans/2026-08-30-foreman-store.md` — 6 tasks, 47 steps

Plan 1: `docs/superpowers/plans/2026-08-29-foreman-shell-and-brand.md`

## Plan 1 tasks

- [x] **Task 1** — Repo scaffold and a loading extension *(code done; in-app verification pending)*
- [x] **Task 2** — The Foreman theme *(5 tests green; in-app verification pending)*
- [x] **Task 3** — The board domain model *(14 tests green)*
- [x] **Task 4** — The board shell: columns and gate thresholds *(5 tests green)*
- [x] **Task 5** — The job ticket and the gate stamp *(8 tests green)*
- [x] **Task 6** — Identity polish: fonts, persistence, masthead *(4 tests green)*

**Plan 1 complete. 36 tests passing, typecheck clean, verified in the running app.**

### Verified live in Nimbalyst

- Extension builds and `Foreman` appears in the navigation gutter.
- `aiSupported: false` holds — the panel takes the full content area with no chat sidebar intruding.
- Foreman Day appears in the theme picker and recolors the whole app (`--nim-bg` = `#F2EDE3`, `--nim-primary` = `#3B3A8F`).
- Board renders five columns with both gate channels between them, carrying truthful blocked-counts.
- Zilla Slab and IBM Plex Mono both render from the bundled faces.
- Gate stamps (PASS / CONCERNS / NOT VERIFIED) read as the signature element.
- Every ticket is keyboard reachable with a 2px focus ring; exhausted retries flag red.
- At a 900px viewport the board scrolls inside itself (1284 > 852) and the document does not overflow.

## Recent decisions

- **The design gate is by exception, not unconditional** (amends spec §4 step 3). BA runs on submit and auto-advances when it asserts completeness with no unanswered questions. Silence never advances a ticket — `completeness: complete` must be present.
- **Tickets are files on disk.** `.foreman/<id>/` holds one markdown file per role. Git history is the audit trail. This replaces the `board.v1` storage built in Plan 1.
- **The backend module is the only writer.** Panel and agents both go through its tools.
- **Registration is not a security boundary.** `callBackendTool` reaches only registered tools, so every tool must be registered and anything the panel can call an agent could call. The four withheld tools are enforced by subagent tool allowlists plus a `PreToolUse` hook, which land with the roles plan — until then nothing enforces the gate.
- **The host gets one patched line** so Nimbalyst launches into Foreman, recorded in `host-patches/` with a changelog for reapplication.

## Decisions locked

- **Base:** private Nimbalyst extension `com.foreman`, closed-source, MIT notice preserved.
- **Engine:** Claude Code on the Max subscription. `ANTHROPIC_API_KEY` never set. Codex secondary so QA is cross-harness.
- **Memory:** reuse the `nimbalyst-memory` engine as-is; Foreman builds only typed handoffs.
- **Roles:** native Claude Code subagents + hooks + skills before any bespoke orchestration.
- **Identity:** job-ticket manila, stamp-pad indigo accent, Zilla Slab + IBM Plex Mono, gate stamp as the signature.

## Known constraints

- **Node 24 required throughout** (`nvm use 24`). npm 10.9.3 on Node 22 fails Foreman's install with an arborist crash (`Cannot read properties of null (reading 'edgesOut')`); npm 11.6.0 on Node 24.9.0 works. Use Node 24 for everything, not just Nimbalyst.
- **The panel never owns host chrome** — title bar, gutter, project rail, window frame stay Nimbalyst's. Foreman states its own name via an in-canvas masthead instead.
- **Serif cannot reach the host chrome.** The theme system carries colors only; typography is panel-scoped. Accepted as a deliberate chrome-vs-canvas split.

## Open questions

- ~~Symlink vs rsync~~ **Answered: the symlink works.** npm workspaces picks it up as `node_modules/@foreman/extension -> packages/extensions/foreman`. No sync loop needed.
- Whether escalation to a standalone app on the vendored runtime is ever needed. Deferred until the chrome ceiling actually binds.

## Verified live (Plan 2)

- Backend module starts in its utility process and registers all eight tools.
- The board renders tickets read from `.foreman/` — a file written while the app
  was open appears on reload, proving the board is a projection, not a copy.
- Auto-advance: a ticket with `completeness: complete` and no open questions
  advances to Dev with a `PASS auto` stamp; one with no `requirements.md` holds
  at BA and raises the design gate count.
- A malformed ticket renders with its file path and parse error and is never
  dropped; a store that is down shows a banner with a working Retry, not an
  empty board.

## Environment gotchas found the hard way

- **`ELECTRON_RUN_AS_NODE=1`** is set in VS Code integrated terminals. It makes the Electron binary run as plain Node, so the app crashes at startup with `Cannot read properties of undefined (reading 'on')` on `electron.app`. Launch with `env -u ELECTRON_RUN_AS_NODE npx electron-vite dev`.
- **`@nimbalyst/extension-sdk` must be linked into this repo**, not just present in the Nimbalyst workspace. The build runs from Foreman's real path, so Node resolves up Foreman's tree and never reaches Nimbalyst's `node_modules`. Fixed with `npm i -D file:../nimbalyst/packages/extension-sdk`.
- **The SDK needs building before first use**: `npm run build --workspace=@nimbalyst/extension-sdk`.
- **Use fontsource `latin-*` entrypoints.** The unscoped ones inline every subset as base64 and push the built CSS from 275kB to 581kB.
- **`enablement.default` must be `"disabled"`.** It is the only value the SDK supports (`permissions.ts:82`); `"enabled"` silently stops the backend module from starting.
- **Two React copies break the tests.** `extension/` has its own `node_modules` as an npm workspace of the Nimbalyst checkout. `vitest.config.ts` aliases and dedupes `react`/`react-dom` to the root copy; without it every hook test fails with "Invalid hook call".
- **The root `tsconfig.json` needs `"node"` in `types`.** `["vitest/globals"]` alone excludes Node types, so `node:fs/promises` fails to resolve. The extension's own tsconfig excludes test files — it is for the build only.
- **Never restart Electron while the old instance is shutting down.** The single-instance lock makes the new process exit immediately with an empty renderer. Wait for the process to disappear first.

## Notes

- `README.md` carried an uncommitted edit predating this work ("A new beginning" vs the original "A one-stop solution for all problems"). It was swept into commit `ca67ac0` by a `git add -A`; revert it out if it should stand alone.
- Two conveniences were folded forward from later plan steps into the initial scaffold: `resolveJsonModule` in `tsconfig.json` (plan had it conditional in Task 2) and `@testing-library/user-event` in devDependencies (plan installed it in Task 5).
- The app's theme was switched to Foreman Day during verification. Change it back in the theme picker if you want monokai.
- `host.d.ts` is a hand-written mirror of the host contract. It was wrong once already (`storage.get` is synchronous, not a promise) and the mistake reached the running app because the tests mocked the same wrong shape. **When adding a member, copy the real signature from `packages/extension-sdk/src/types/panel.ts` rather than inferring it.**
