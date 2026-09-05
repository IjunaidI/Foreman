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

**Superseded by A16 (2026-09-04).** `nimbalyst-memory` lived inside the host
Foreman left. The typed handoffs are files in `.foreman/`; a retrieval layer
over them is a later feature of Foreman's own, not a reuse.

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

Full design: `docs/specs/2026-08-29-foreman-store-and-design-gate-design.md`

---

# Rev 3 direction — decided 2026-09-02

These supersede §4 and any amendment above where they conflict. They are
product decisions, not audit findings, and they were taken after running real
tickets through the Plan 4b pipeline. **A future session that finds itself
adding a human step, a selector, a confirmation, or a jargon label should read
A11 first and justify the addition against it in writing.**

## A11. The audience is non-technical, and the default is unattended

Foreman is for a person who is not an engineer, building something solid by
describing what they want and watching it move through Planning, Building and
Checking with the feeling that it is under control. Two consequences:

- **Friction is a defect.** The path from a typed request to shipped code is
  unattended by default. Every stop for a human is by exception and needs a
  reason recorded in the spec that introduces it. A10 already says this for the
  design gate; A11 says it for the whole pipeline.
- **A strong recorded assumption beats a question.** BA decides and writes its
  basis down; it asks only for intent it genuinely cannot read from the request
  or the repository. The post-hoc review surface (the assumptions section) is
  the safety, not the question.

What was true before and stays true: silence never advances a ticket (A10),
`NOT_VERIFIED` is never a silent pass, the store recomputes verdicts from
evidence, and agents never set human gates. None of that is friction — it is
what makes the unattended path trustworthy.

## A12. Effort is decided by BA, and every role scales to it

BA's first act on a ticket is to size it: `small`, `standard`, or `full`. The
person never picks. Every ticket still walks Planning → Building → Checking,
because the audience's sense of control comes from watching that happen; the
effort sets how *deep* each role goes, not which roles run.

- `small` — one coherent change a person could describe in a sentence and check
  by looking: copy, docs, config, a rename. A handful of criteria, no questions,
  QA verifies by inspection and existing checks.
- `standard` — one feature with a testable behaviour touching a few files.
  Capped criteria and assumptions; QA writes tests one-for-one.
- `full` — a new subsystem, several features, anything touching the data model
  or auth, anything where a wrong assumption costs a day. Today's behaviour.

Caps are enforced in the store, not only in the prompt (the lesson of the two
shape bugs): a declared effort that the criteria count does not fit is raised to
the smallest that does, so the label on the card is always honest.

Design: `docs/specs/2026-09-02-foreman-right-sizing-design.md` (Plan 7).

## A13. A worktree per ticket, and the pipeline ends with a ship

**Supersedes §4 steps 4 and 6, and folds Plans 5 and 6 into Plans 8 and 9.**

- When a ticket enters Building the backend module creates branch
  `foreman/<id>` and a worktree outside the workspace and records both on the
  ticket. Engineer and QA work there; the guard denies them writes anywhere
  else. The workspace the person is looking at never changes under them, and
  several tickets can be in flight at once.
- Roles chain unattended, the board refreshes while anything runs, and the
  ticket shows a live activity feed tailed from the Claude CLI transcript
  (`~/.claude/projects/<escaped cwd>/<session>.jsonl`, whose first line carries
  the exact prompt Foreman sent — verified on the FM-001 Engineer run).
- A QA pass leaves the branch green. At Ready, Foreman syncs the branch against
  the latest main: if main moved, it merges main in, an Engineer session
  resolves any conflict, and the ticket is re-checked — fast path is the command
  QA recorded, fallback is a full QA run — before it is shippable again. The
  ticket records which main commit it was last checked against, so staleness is
  derived, not assumed. Every other Ready ticket is re-synced after each ship.
- **Ship** squash-merges to main, one commit per ticket, pushes, and removes the
  worktree and branch. One button by default; a per-project toggle makes it
  automatic on a fresh PASS. Projects with no git or no remote are handled, not
  refused.
- The host's `sendPrompt` has no working-directory option, so the backend module
  manages worktrees itself and the prompt hands the agent its path. The
  `planning` extension was the earlier candidate for this and is no longer
  needed.

Two known costs: a worktree has no `node_modules`, so a ticket's first build
installs; and the person cannot try a feature in their running app until it
ships. A "run this ticket's version" affordance is deferred to the UI plan.

Plan 8 (autopilot on worktrees) and Plan 9 (ship) each get their own design.

## A14. Plain language on every surface

Columns read Requests · Planning · Building · Checking · Ready. Criteria are
"What done looks like"; assumptions are "What Foreman decided for you"; the
activity feed says "Editing README.md", never a tool name. Intake is one box.
The stage ids, gate ids, and role names in code and on disk do not change — the
files are the audit trail and the code is the domain model; only the labels a
person reads change. The manila-and-indigo identity and the stamp stay.

Plan 10 (the face) gets its own design, with visual directions to choose from.

## A15. Order of work

7 Right-sizing → 8 Autopilot on worktrees → 9 Ship → 10 The face. Plan 7 is
first because it is small and makes every later live run shorter; Plan 10 is
last because it restyles surfaces the other three create.

## A16. Foreman is its own desktop app

**Supersedes A1, A2, A5, A6, A8, A9, and the "host" language in A13.
Decided 2026-09-03, cut over 2026-09-04.**

Foreman ran for a week as a panel inside the Nimbalyst editor. It consumed six
host calls and sixty lines of contract, and every workaround in the Plan 8
designs came from a host limit: no working directory on a session, no way for
the backend to start one, no way to tell an agent caller from a panel caller,
a feed that tailed transcripts because the stream was not exposed. Upstream
moved faster than Foreman and broke it once. A14 asks for plain language on
every surface, and the surfaces that mattered most were chrome Foreman did
not own. So Foreman is an Electron app of its own.

- **What changed.** Electron main owns the store, the runs, the session
  runner, and the autopilot, and outlives the window. A role runs as the
  session's main-thread agent through the Claude Agent SDK, with the worktree
  as `cwd`. Each role gets an in-process MCP server built from its own tool
  list, so the withheld tools are never constructed rather than denied. The
  feed reads the SDK stream. The board talks to main over a typed IPC surface.
- **What did not.** The store, the decisions, the board, the styles, the roles
  plugin and its guard, every test, every spec and plan, and every rule in
  A10–A15. The tool names changed once (`mcp__foreman__<tool>`) and the plugin
  changed with them.
- **What was kept from the host.** Eight helper files under
  `app/main/session/vendor/`, copied under MIT and listed in `NOTICE`, which
  hold the environment rules a Max login needs. Foreman maintains them now.
- **What this costs.** No collaboration, remote or mobile surface; those were
  a client for the host's relay and never Foreman's. A read-only remote board
  over `.foreman/` is a later, small feature. Signing and notarising the app
  is Plan 9's.

The only upstream after this is the SDK, pinned exactly and bumped on purpose.

## A17. Memory is what a project's tickets already recorded

**Drafted 2026-09-05, after Plans 8b and 9a; confirmed by the person as
written the same day. Supersedes §6 and A3's reuse of the host's memory
engine, which A16 removed.**

Today nothing carries context from one ticket to the next. Every BA reads
the repository from scratch; every Engineer rediscovers the test command;
every QA re-derives where the tests live. The typed hand-off files under
`.foreman/<id>/` are the only memory, and they are per ticket.

- **What is remembered.** Only what a ticket already proved: the assumptions
  BA recorded with their basis, the decisions Engineer wrote in its notes,
  the command QA ran, and the files each role touched. Nothing is written
  from a model's summary of itself; a memory is a fact with a ticket id
  behind it.
- **Where it lives.** `.foreman/memory.md`, in the project, beside the
  tickets, written by main at ship time (constraint 9: main is the only
  writer). One section per kind — *how this project is checked*, *how it is
  laid out*, *decisions taken* — each line ending in the ticket that
  established it. Git history is its audit trail like everything else in
  `.foreman/`.
- **How a role reads it.** A store tool, `get_project_memory`, granted to
  all three roles and named first in each rubric's run. BA reads it before
  the repository, so a decision taken on FM-003 is not re-litigated on
  FM-009; Engineer and QA read it before looking for the test command.
- **How it stays honest.** A line is dropped when its ticket is recalled
  (the assumption was wrong) and rewritten when a later ticket contradicts
  it, with the newer ticket id. A person can delete any line; the file is
  theirs to read and prune, and the board shows it under the project name.
- **Nothing crosses projects.** A person's second project starts empty. A
  memory that travels between projects is a preference, and preferences
  are Plan 10's intake, not this.

**Why not a memory engine:** the failure this guards against is a role
acting on something nobody can trace. A distilled file with ticket ids is
checkable in a way an embedding store is not, and it costs no new process.

Plan 11 gets its own design after Plans 12 and 10.

## A18. Chat is with BA, and every message is intake

**Drafted 2026-09-05; confirmed by the person as written the same day. A
new human surface, so A11 requires the reason: today the only way to change your mind about a
ticket is `Send back to BA` with a reason box, which is a form, not a
conversation, and it exists only after the design gate.**

- **What the chat is.** A conversation with BA about what the ticket should
  do. It is not a way to steer Engineer or QA mid-run: the criteria are the
  contract every role builds and checks against, and a message that changes
  them is a change of requirements, which is BA's job. Steering a build is a
  new ticket or a send-back, never a whisper to the Engineer.
- **Where it lives.** `.foreman/<id>/chat.md`, one entry per message, each
  with who said it and when. BA's questions and the person's answers are
  entries in it too, so the answer-a-question flow becomes one case of the
  chat rather than a separate surface.
- **What a message does.** At BA, it starts BA with the message; BA revises
  the requirements and either asserts completeness again or asks back. After
  the design gate, it is a recall with the message as the reason: the
  ticket returns to BA, BA revises, and the loop runs on from there — an
  Engineer already at work finishes its run and its notes are simply older
  than the new verdict will be. At Review or Shipped, a message that asks
  for more is a new ticket, and the chat says so and offers to create it
  with the message as its summary.
- **What it never does.** It never advances a ticket. Silence never advances
  (A10) and neither does a message: only BA asserting completeness with no
  open question does, exactly as now.
- **On screen.** The chat is the ticket's first section, above the criteria,
  because for the audience in A11 it is the thing they came to do. BA's
  questions appear there as messages. Plan 10 restyles the ticket knowing
  this.

Plan 12's design is `docs/specs/2026-09-05-foreman-chat-design.md`; it
precedes Plan 10.
