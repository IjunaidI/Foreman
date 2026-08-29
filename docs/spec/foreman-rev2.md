# Foreman — Spec (Rev 2, as amended by the 2026-08-29 codebase audit)

## 1. What Foreman is

A desktop tool that drives Claude Code, on a Max subscription, through a gated
Business Analyst → Engineer → QA pipeline, with a shared memory layer carrying
context between agent sessions.

The gap: harness UIs (Nimbalyst, Vibe Kanban, Sculptor) give parallel sessions
but no BA/Dev/QA role chain. Pipeline frameworks (BMAD, spec-kit) give the role
chain but ship as prompt packs with no desktop app and mostly no real test
execution. Foreman is the intersection: desktop UI + gated role pipeline + a QA
agent that actually runs tests + persistent memory + subscription auth.

## 2. Locked decisions

- **Base:** Foreman is a **private Nimbalyst extension** (`com.foreman`), not a
  fork. Nimbalyst is MIT. Foreman is closed-source, free, non-open-source.
- **Engine:** Claude Code on the Max subscription. `ANTHROPIC_API_KEY` is never
  set anywhere. Codex is the secondary engine so QA review is cross-harness.
- **Roles:** BA, Engineer, QA, plus a human-owned design gate between BA and
  Engineer. Implement as Claude Code **subagents + hooks + skills** before
  writing any bespoke orchestration.
- **QA executes:** generates tests, runs them, reports per-criterion pass/fail,
  loops back to Engineer with bounded retries (default 3). Any criterion without
  a runnable assertion reports as **not verified**, never silently passed. Gate
  semantics borrowed from BMAD: PASS / CONCERNS / FAIL / WAIVED.
- **Memory:** reuse Nimbalyst's `nimbalyst-memory` engine as-is for passive
  retrieval; Foreman builds only the **active typed-handoff** layer on top.
- **Portability:** pipeline, memory wiring, agents, and skills live in the
  backend module and configuration — not in UI — so they survive an escalation
  to a standalone app on the vendored runtime.
- **Out of scope:** PR review routing, CI/CD, deploy automation, multi-tenant or
  hosted use.

## 3. Scope

**v1 in:** the three-role pipeline with the human design gate; the shared memory
layer with typed handoffs; real local QA test execution with bounded loop-back;
a pipeline board whose columns are stages.

**v1 out:** PR/CI/CD, deploy, hosted use.

**Phase 2:** context-rot detection and session rotation; a background heartbeat
on free/local models; remote and browser access; a deterministic host
orchestration engine if native primitives prove too loose.

## 4. Pipeline

1. **Intake** — a plain-language request against a project.
2. **BA** — reads repo context, produces requirements with Given/When/Then
   acceptance criteria and open questions. Read-only on source.
3. **Design gate (human)** — review requirements, answer open questions, approve
   or supply the design. Requirements approval and design approval are one gate.
4. **Engineer** — implements strictly against approved criteria on a feature
   branch in its own worktree, commits, writes implementation notes.
5. **QA** — generates tests mapped 1:1 to acceptance criteria, runs them, drives
   the app for an exploratory pass, writes a test report with a gate verdict.
   Runs on Codex so Claude does not grade its own work.
6. **Loop or gate** — on failure, back to Engineer with the failing report,
   bounded retries, then halt and surface. On pass, optional final human review.

Board columns: Intake, BA, Dev, QA, Review. Cards carry typed chips:
requirements, test report, gate 1, gate 2, retry N of 3.

---

# Amendments from the 2026-08-29 audit of nimbalyst/nimbalyst @ v0.33.1

These supersede Rev 2 where they conflict. Each is verified against the source.

## A1. The base decision changed: extension, not fork

Rev 2 assumed the extension surface was too bounded for orchestration. It is not.
Contribution points are `agents`, `backendModules` (utility-process, with
`mcp-server-register` and `secrets-read` permissions), `panels` (including
`placement: "fullscreen"`), `settingsRoutes`, `aiTools`, `themes`, and
`claudePlugin` slash commands.

`electron` is 615k lines across 2,659 files — not a thin shell — so
"fork and reshape the frontend" is far more expensive than Rev 2 assumed.

## A2. The runtime is shell-independent, which keeps escalation cheap

`runtime` → `electron`: **2 files**, both `import { app } from 'electron'` for
path resolution only. `electron` → `runtime`: **976 files** across ~40 subpaths.
`runtime` publishes a curated 40+ entry `exports` map.

But `@nimbalyst/runtime` is `"private": true` — not installable from npm. An
escalation means vendoring, not depending. The runtime is also not headless: it
ships Lexical, jotai, canvas, and a React UI kit, with React as a peer dep.

## A3. The memory spine already exists — reuse it

`packages/extensions/nimbalyst-memory` implements Rev 2 §6: chunker, indexer +
watcher, pluggable embedders (local + OpenAI), facts store, hybrid retrieval, an
MCP server, and a 12-file test suite. Its README states the engine has
"ZERO app imports … the extraction seam."

It is markdown-index-backed rather than PGLite. This suits Foreman: typed
handoff artifacts are markdown at known paths, which the engine indexes natively.

**Foreman does not rebuild this.** Foreman builds the typed-handoff layer only.

## A4. The billing risk is largely mitigated upstream

Rev 2 named Agent SDK billing as the single biggest external risk and drew an
"interactive CLI vs headless SDK" distinction. That is not the distinction that
matters. Upstream uses the SDK purely as transport: it spawns the local `claude`
binary via `pathToClaudeCodeExecutable`, and that binary performs subscription
auth.

`sdkOptionsBuilder.ts:373-375` strips `ANTHROPIC_API_KEY` from process env, shell
env, and settings env, with a comment recording a user who was billed when a
`.env` leaked one through. `claudeConfigDir/index.ts` warns "do not add an env
fallback."

Foreman's rule stands unchanged: never set `ANTHROPIC_API_KEY` anywhere.

## A5. What the fullscreen panel actually owns

`placement: "fullscreen"` means "takes over the main **content area**." The
Foreman subtree begins at `data-layout="extension-panel-fullscreen"`, six levels
deep in `App.tsx`.

**Not Foreman's:** `WindowTopBar` (with its `'Nimbalyst'` name fallback, git
status, panel controls), `ProjectRail`, `NavigationGutter` (Foreman contributes
one button: icon, title, order, tooltip), `AccountExpiryBanner`,
`TerminalBottomPanel`, the extension bottom panel, the window frame.

**Foreman's:** everything inside `PanelContainer`, as arbitrary React.

**Required:** set `aiSupported: false` on the board panel. That flag is what
makes `App.tsx` force Nimbalyst's own `ChatSidebar` at a fixed `w-[400px]`
*inside* the Foreman region. `aiTools` is an independent top-level contribution —
11 extensions register tools with no panel at all — so Foreman keeps its tools
and its full width, losing only the `PanelAIContext` UI↔agent state bridge, which
the backend module makes redundant.

## A6. The theme layer: 20 colors, no typography

Central token layer is CSS custom properties `--nim-*` on
`document.documentElement`. The public override is `contributions.themes` —
data-only, no JS.

Overridable keys (`ThemeColorKey`, exactly 20):
`bg, bg-secondary, bg-tertiary, bg-hover, bg-selected, bg-active, text,
text-muted, text-faint, text-disabled, border, border-focus, primary,
primary-hover, link, link-hover, success, warning, error, info`

`ThemeColors = Partial<Record<ThemeColorKey, string>>`, so partial overrides fall
back to the base light/dark theme. An optional `monaco` block themes code
surfaces.

Reach is better than expected: `windowChrome.ts` reads `--nim-bg-secondary`,
`--nim-text`, and `--nim-bg` and pushes them to `setTitleBarOverlayColors`,
persisting `--nim-bg` so the OS paints the right canvas at launch. **The theme
recolors chrome Foreman does not structurally own, including the title bar.**

**Typography is not themable.** `ThemeContribution` is
`{ id, name, isDark, colors, monaco? }` — no font field. The body font is
hardcoded at `index.css:30` as a system sans stack, not a variable. A
`--nim-font-mono` var exists; there is no sans/body equivalent.

**Consequence for Foreman's identity:** cream is reachable app-wide, down to the
OS title bar. Serif is reachable **only inside the Foreman panel subtree**, via
the extension's own CSS. The accepted outcome is a cream app with system-sans
chrome and a serif Foreman board — a deliberate chrome-vs-canvas split.

There are no spacing, radius, shadow, or type-scale tokens. Every non-color token
is Foreman's own, scoped to its panel.

## A7. Licensing — confirmed, closed-source Foreman is fine

Root `LICENSE`: MIT, © 2024–2026 Nimbalyst Inc. `LICENSING.md`: "This repository
is licensed under the MIT License." Explicit `"license": "MIT"` on `runtime`,
`extension-sdk`, `electron`, `cli`, and all four collab packages.

The AGPL report circulating publicly does not apply: `LICENSING.md` scopes it to
the collaboration **sync server** (the Cloudflare Worker behind
`wss://sync.nimbalyst.com`) and calls it "a separate project." It is not in this
repository.

MIT permits proprietary, closed-source, free distribution provided the copyright
and permission notice are preserved. Foreman ships a `NOTICE` file carrying the
Nimbalyst MIT notice.

In the extension phase Foreman redistributes none of Nimbalyst's code — the user
installs Nimbalyst themselves. This becomes material only at escalation, when
vendoring `runtime` and the memory engine. Reused extensions
(`nimbalyst-memory`, `playwright`, `planning`) carry no per-package `license`
field and rely on the repo-wide statement; if the memory engine is vendored,
copy the root LICENSE alongside it and record provenance.

This is a reading of license files, not legal advice. Confirm with counsel before
any commercial launch.

## A8. Dev loop and trust domain

`getBuiltinExtensionsDirectory()` resolves, in development, to
`packages/extensions/` relative to the electron package. Built-in extensions are
"the same trust domain as the app itself, which is why their backend modules are
auto-granted and the consent prompt is skipped."

So Foreman developed at `packages/extensions/foreman` in a local Nimbalyst
checkout gets its backend module auto-granted — no consent prompt in the dev
loop. Foreman's source of truth remains its own repository; the directory is
linked in.

## A9. Extension contracts (verified)

- Entry module exports: `activate()`, `deactivate()`, `panels`, `aiTools`.
- `panels` is `Record<string, { component, gutterButton?, settingsComponent? }>`.
- Panel components receive `PanelHostProps = { host: PanelHost }`.
- `PanelHost` provides: `panelId`, `extensionId`, `theme`, `workspacePath`,
  `onThemeChanged`, `openFile`, `openPanel`, `close`, `isSettingsOpen`,
  `openSettings`, `closeSettings`, `ai?`, `onWorkspaceEvent`, `storage`, `files`,
  `exec`, `data`.
- Build is `vite build` using `createExtensionConfig` / `mergeExtensionConfig`
  from `@nimbalyst/extension-sdk/vite`.
- Unit tests run under the repo-root vitest, which aliases `@nimbalyst/runtime`
  and the SDK to their `src`.

## A10. The design gate is by exception, not unconditional

**Supersedes §4 step 3.** Rev 2 has the human review requirements, answer open
questions, and approve every ticket before Dev. That is replaced.

You submit a task with details; BA runs; if BA asserts the requirements are
complete and no question is unanswered, the ticket advances to Dev on its own,
recorded as `by: auto`. It stops for you only on complication.

Rationale: a gate cleared on every ticket becomes a rubber stamp, and a rubber
stamp is indistinguishable from no gate. A gate that fires rarely is one that
actually gets read.

The risk this introduces is the inverse of the old one. Previously the danger
was approving without reading; now it is **BA failing to ask**, letting an
under-specified ticket reach Dev with no human in the loop and nothing
surfacing it. Therefore silence never means consent: advancing requires an
explicit `completeness: complete` assertion from BA, and its absence holds the
ticket. A human can override either way, and `recall_ticket` pulls back a
ticket that already advanced.

Full design: `docs/superpowers/specs/2026-08-29-foreman-store-and-design-gate-design.md`
