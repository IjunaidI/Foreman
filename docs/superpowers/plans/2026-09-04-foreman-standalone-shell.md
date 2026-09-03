# Foreman Standalone Shell (S2) Implementation Plan

**Goal:** Foreman runs as its own Electron app over the same store, board and
roles it has today, at parity with the extension: a ticket goes from
`Create ticket` to Review unattended, a QA FAIL loops back to Engineer, and the
pipeline keeps running with the window closed.

**Architecture:** One `BrowserWindow` over the moved `board/` and `styles/`.
The renderer reaches main through a single typed invoke channel (`foreman:call`)
carrying the same tool names the backend module registered, plus a push channel
(`foreman:changed`) so the board reloads the moment a store write or a run
settles. Main owns the store (the old `backend.ts` methods as plain functions),
the runs (prepare → run → finish, one per role and ticket), the autopilot loop
(so it outlives the window), and the session runner: `query()` from the pinned
SDK with the role as the **main-thread agent**, a **per-role in-process MCP
server** built from that role's tool list (construction is the tool boundary;
`WITHHELD_FROM_AGENTS` stays as the assertion), `strictMcpConfig`, an explicit
model, and the S1 env rules. The activity feed is fed from the SDK message
stream into a ring buffer answered by `get_run_log`, so nothing reads `~/.claude`.

**Tech stack:** Electron 43.2.0, electron-vite ^4, vite ^7, electron-builder ^26
(the versions Nimbalyst has proven with this SDK), React 19, vitest 4,
`@anthropic-ai/claude-agent-sdk` **0.3.257 exactly**, zod 4, Node 24 for tooling.

**Spec:** `docs/2026-09-03-standalone-kickoff.md` (S2 section). Live facts:
`STATUS.md` "Verified live for S1". Reference implementation of the runner's
rules: `app/spike/run-ba.ts`.

## Context

The decision to leave the Nimbalyst host is made (kickoff, 2026-09-03). S1
proved the only risky part: BA ran from a plain Node process through the SDK on
the Max login with no API key, and taught four things this plan is built on:
the role must be the main-thread agent (an in-process MCP server is only
serviced while the query turn is alive), `strictMcpConfig` is required (without
it the person's own MCP servers, Gmail included, mount inside a role session),
the model must be set explicitly, and bare `allowedTools` shadow `canUseTool`.
S2 is the shell around that. S3 (cutover) then removes every remaining
Nimbalyst reference; Plan 8b (worktrees) follows on the new shell.

Exploration established the real host surface is three things — one
`callBackendTool` chokepoint in `foremanClient.ts`, one `sendPrompt` call in
`agentSession.ts`, and `host.storage` for the autopilot toggle — and that no
test uses `vi.mock`; every host fake goes through `setForemanServices`. So the
renderer cutover is small and the seam survives as a settable bridge.

## Decisions taken (with the person, 2026-09-03)

- **Model policy:** explicit per role in one table, all starting at
  `claude-fable-5-1[1m]` (what the person's CLI runs today). Changing a role's
  model is one line. Sessions never read the person's `~/.claude/settings.json`.
- **Project selection (A11 written reason: the app must know which folder):**
  `--project <path>` or `FOREMAN_PROJECT` for dev and CDP; otherwise the last
  project remembered in userData; otherwise one native folder dialog on first
  launch. Zero friction after the first run. A "Change project" control is
  Plan 10's.
- **Packaging stays in S2** as the last task: an unsigned mac DMG that runs BA
  on `~/foreman-demo`.
- **The extension dies when S2 merges.** `store/`, `board/`, `styles/` and
  `claude-plugin/` are `git mv`'d. What is left in `extension/` (`index.tsx`,
  `host.d.ts`, `manifest.json`, `backend.ts` shell, `vite.config.ts`,
  `package.json`) is dead and S3 deletes it. tsconfig and vitest stop
  including `extension/`.
- **Plugin tool names change in S2** to `mcp__foreman__<tool>` (server key
  `foreman`, unprefixed tool names). With the role as main-thread agent the
  frontmatter `tools:` list binds the session, so the rename must land before
  the first live run (Task 4), not at the end.

## Global constraints

- Never set `ANTHROPIC_API_KEY`. Main deletes both keys from `process.env` on
  its first line **and** the runner strips them from every env source and
  throws if one survives. A test asserts the spawn env has neither.
- Pipeline logic stays pure: `app/shared/{types,stages,transitions,autopilot}.ts`
  import nothing from Electron, React, or the store's I/O.
- `app/main/index.ts` is wiring only; nothing in it is unit-tested, so nothing
  in it may contain a decision. Every decision lives in a tested module that
  takes its dependencies as arguments.
- `.foreman/` fixtures are written from Bash (the repo hook denies Write/Edit).
- Capture exit codes; never pipe a test run into `grep`.
- Before every commit: `npm run test:run` and `npm run typecheck` green.
- Every task ends with the app running. The window is the parity instrument;
  screenshots through CDP on port 9222 as today.
- **Loop numbers, verbatim (unchanged from 8a):** `retry.limit` 3;
  `STALE_RUN_MS` 30 min; board poll 3 s busy / 15 s idle; feed keeps 60 events;
  autopilot backstop interval 15 s, debounce 250 ms; runner stall watchdog
  600 s (`DEFAULT_STREAM_STALL_MS`), run time box 30 min (= `STALE_RUN_MS`).
- **The prompt sentences, verbatim.** BA: `Write requirements for Foreman
  ticket <id>.` Engineer: `Implement Foreman ticket <id>.` QA: `Test Foreman
  ticket <id>.` Engineer re-run: `QA failed Foreman ticket <id> on attempt <n>
  of <limit>. Fix it.` No prompt says "subagent": the role is the session.
- Commit trailer: `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`.

## Step 0 — before executing

Copy this file to `docs/superpowers/plans/2026-09-04-foreman-standalone-shell.md`,
commit it on a new branch `feat/standalone-shell` from `main`, and run
`git log --oneline origin/main..HEAD` — the push from a terminal is still owed.

---

## File map

| Path | Origin | Task |
|---|---|---|
| `electron.vite.config.ts` | new | 1 |
| `app/main/index.ts` | new — window, project, IPC wiring, lifecycle | 1, grows 2/5/6 |
| `app/main/store/*` | `git mv extension/src/store` (minus `ticketSchema.ts`) | 1 |
| `app/main/tools.ts` | `git mv extension/src/backend.ts`, refactored to `createTools(root)` | 1, 2 |
| `app/main/ipc.ts` | new — `handleCall` envelope, `isMutating` | 2 |
| `app/main/project.ts`, `app/main/settings.ts` | new | 2 |
| `app/main/session/vendor/*` | copied from Nimbalyst (MIT) | 3 |
| `app/main/session/{roles,env,server,feed,runner}.ts` | new | 4 |
| `app/main/runs.ts` | new — ex `agentSession.runRole` + in-flight guard | 5 |
| `app/main/autopilot.ts` | new — the loop, ex `useAutopilot` | 6 |
| `app/preload.ts` | new — `window.foreman` bridge | 2 |
| `app/shared/{types,stages,transitions,autopilot}.ts` + tests | `git mv` from `board/` | 1 |
| `app/shared/ticketSchema.ts` | `git mv` from `store/` (type-only module, both processes import it) | 1 |
| `app/shared/ipc.ts` | new — the IPC contract | 2 |
| `app/renderer/{index.html,main.tsx,global.d.ts}` | new | 1, 2 |
| `app/renderer/board/*`, `app/renderer/styles/*` | `git mv` | 1 |
| `app/renderer/board/{foremanClient,agentSession,useAutopilot,useTickets,useTicketDetail}.ts`, `{TicketModal,IntakeDialog,BoardPanel}.tsx` | rewritten to the bridge | 2 |
| `app/renderer/board/agentTools.ts` | deleted — `session/roles.ts` replaces it | 4 |
| `app/claude-plugin/*` | `git mv extension/claude-plugin`; tools renamed | 1, 4, 7 |
| `app/main/tools.test.ts`, `app/main/claudePlugin.test.ts` | moved from `extension/src/` | 1 |
| `NOTICE` | copied files listed | 3 |
| `.claude/hooks/verify.sh`, `.claude/skills/running-foreman/{SKILL.md,cdp.mjs}`, `STATUS.md` | modified | 2, 8 |
| `electron-builder.yml`, `build/entitlements.mac.plist` | new | 9 |

## Facts that shape the code (verified against installed packages)

- **The SDK is ESM-only** (`"type":"module"`, `main: sdk.mjs`, no CJS build)
  and uses `import.meta.url` to find its native binary. It must never be
  bundled: main is emitted as ESM (`out/main/index.mjs`, root `package.json` is
  already `"type":"module"`) with `externalizeDepsPlugin()` and the SDK in
  `dependencies`. `require.resolve` → `createRequire(import.meta.url)`;
  `__dirname` → `import.meta.dirname`.
- **Preload stays sandboxed** by forcing the preload chunk to CJS
  (`preload.build.rollupOptions.output = { format: 'cjs', entryFileNames: '[name].cjs' }`)
  so `contextIsolation: true, sandbox: true` hold. Fallback if electron-vite
  refuses the override: `sandbox: false`, still `contextIsolation: true`.
- **Two things must live outside the asar** because a separate process opens
  them: the native binary and the plugin directory (`guard-store.sh` is mode
  755 in git and must stay executable). Dev: binary via `createRequire`
  resolve, plugin at `path.join(app.getAppPath(), 'app/claude-plugin')`
  (`app.getAppPath()` is the repo root in dev; `import.meta.dirname` is
  `out/main`, not the source tree). Packaged: binary at
  `process.resourcesPath/app.asar.unpacked/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude`,
  plugin at `process.resourcesPath/claude-plugin` via `extraResources`.
- **IPC errors need an envelope.** A rejection inside `ipcMain.handle` reaches
  the renderer as `Error invoking remote method 'foreman:call': Error: id is
  required`; the board shows store messages verbatim and tests assert on them.
  `foreman:call` resolves `{ ok: true, value } | { ok: false, error }` and the
  preload rethrows `new Error(error)`.
- `settingSources: ['project']` reads the **target project's**
  `.claude/settings.json` (foreman-demo's), not Foreman's. Fine; recorded.
- `electron-vite dev` has no pass-through for `--remote-debugging-port`; main
  calls `app.commandLine.appendSwitch('remote-debugging-port', '9222')` when
  `!app.isPackaged`. `env -u ELECTRON_RUN_AS_NODE` stays mandatory.
- Single instance: two apps on one project would be two autopilots over one
  store. `app.requestSingleInstanceLock()`; a second launch focuses the first.
- `ticketSchema.ts` has zero runtime imports and is imported by both board and
  store, so it moves to `app/shared/`. `RunEvent`/`RunLog` move to
  `app/shared/ipc.ts`; `runLog.ts` re-exports `RunEvent`.

---

### Task 1: Scaffold, move, boot

Two commits: the mechanical move (no behaviour change, 388 tests still green)
and the scaffold. The moved board compiles against a temporary copy of the old
host interfaces so nothing is rewritten yet; the window shows the masthead and
the "The Foreman store is not running." banner over the moved code.

**Files:**
- Modify: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`,
  `app/spike/tsconfig.json`, `app/spike/run-ba.ts` (imports only)
- Create: `electron.vite.config.ts`, `app/main/index.ts`, `app/preload.ts`,
  `app/renderer/index.html`, `app/renderer/main.tsx`, `app/renderer/host.ts`
- Move: the `git mv` list in Step 2

**Interfaces:** none new. `app/renderer/host.ts` is `extension/src/host.d.ts`
verbatim as a `.ts` module, deleted in Task 2.

- [ ] **Step 1: Dependencies and config**

`package.json`: move `@anthropic-ai/claude-agent-sdk` to `dependencies` (still
`0.3.257`, no caret); add devDependencies `electron@43.2.0`,
`electron-vite@^4.0.0`, `electron-builder@^26.0.12`, `vite@^7.3.6`; scripts:

```json
"dev": "electron-vite dev",
"build": "electron-vite build",
"preview": "electron-vite preview",
"dist": "electron-vite build && electron-builder --mac",
"test": "vitest",
"test:run": "vitest --run",
"typecheck": "tsc --noEmit"
```

`electron.vite.config.ts`:

```ts
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: { lib: { entry: 'app/main/index.ts' } },
  },
  preload: {
    build: {
      lib: { entry: 'app/preload.ts' },
      rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    root: 'app/renderer',
    plugins: [react()],
    resolve: {
      alias: { react: path.resolve('node_modules/react'), 'react-dom': path.resolve('node_modules/react-dom') },
      dedupe: ['react', 'react-dom'],
    },
    build: { rollupOptions: { input: 'app/renderer/index.html' } },
  },
});
```

`app/main/index.ts` (first lines are the key deletion; see Global constraints):

```ts
delete process.env.ANTHROPIC_API_KEY;
delete process.env.OPENAI_API_KEY;
import { app, BrowserWindow } from 'electron';
import path from 'node:path';

if (!app.requestSingleInstanceLock()) app.quit();
if (!app.isPackaged) app.commandLine.appendSwitch('remote-debugging-port', '9222');

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 860, title: 'Foreman',
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
    },
  });
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(path.join(import.meta.dirname, '../renderer/index.html'));
  return win;
}
app.on('second-instance', () => BrowserWindow.getAllWindows()[0]?.focus());
app.on('window-all-closed', () => { /* the pipeline outlives the window; quit is Cmd-Q */ });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
void app.whenReady().then(createWindow);
```

`app/preload.ts`: `contextBridge.exposeInMainWorld('foreman', {})` for now.
`app/renderer/index.html`: `<title>Foreman</title>`, `<div id="root">`, script
`./main.tsx`. `app/renderer/main.tsx`: `setForemanServices(null)`, render
`BoardPanel` through the existing `useTickets`/`useAutopilot` with a host stub
`{ workspacePath: '', storage: { get: () => undefined, set: async () => {} } }`.

`.gitignore` gains `out/` and `dist/`.

Run: `npm install > /tmp/npmi.log 2>&1; echo "install=$?"` then
`npx electron-vite build > /tmp/evb.log 2>&1; echo "build=$?"; ls out/main out/preload out/renderer`
Expected: `install=0`, `build=0`, and the listing shows `index.mjs`,
`index.cjs`, `index.html`. If `out/preload/index.cjs` is missing, apply the
sandbox fallback from "Facts that shape the code" and note it in the commit.

- [ ] **Step 2: The move**

```bash
mkdir -p app/main app/shared app/renderer
git mv extension/src/store app/main/store
git mv app/main/store/ticketSchema.ts app/shared/ticketSchema.ts
for f in types stages transitions autopilot; do git mv extension/src/board/$f.ts app/shared/$f.ts; done
for f in transitions autopilot; do git mv extension/src/board/$f.test.ts app/shared/$f.test.ts; done
git mv extension/src/board app/renderer/board
git mv extension/src/styles app/renderer/styles
git mv extension/claude-plugin app/claude-plugin
git mv extension/src/backend.ts app/main/tools.ts
git mv extension/src/backend.test.ts app/main/tools.test.ts
git mv extension/src/claudePlugin.test.ts app/main/claudePlugin.test.ts
```

Import rewrites (one `sed -i ''` per line, then `git grep` to confirm none remain):

| In | From | To |
|---|---|---|
| `app/renderer/board/**` | `'../store/ticketSchema'` | `'../../shared/ticketSchema'` |
| `app/renderer/board/**` | `'../store/runLog'` | `'../../main/store/runLog'` (type-only; Task 2 replaces) |
| `app/renderer/board/**` | `'./types'`, `'./stages'`, `'./transitions'`, `'./autopilot'` | `'../../shared/<x>'` |
| `app/renderer/board/**` | `'../store/hash'` | `'../../main/store/hash'` (two value imports; constraint 5 debt, unchanged by this plan) |
| `app/main/store/**` | `'./ticketSchema'` | `'../../shared/ticketSchema'` |
| `app/main/store/**` | `'../board/types'` | `'../../shared/types'` |
| `app/shared/**` | `'../store/ticketSchema'` | `'./ticketSchema'` |
| `app/shared/autopilot.ts` | `type { RunOptions } from './agentSession'` | define `RunOptions` in `app/shared/autopilot.ts`; `agentSession.ts` imports it from there |
| `app/shared/ticketSchema.ts` | `'../board/types'` | `'./types'` |
| `app/main/tools.ts`, `tools.test.ts` | `'./board/types'` | `'../shared/types'` |
| `app/main/claudePlugin.test.ts` | `'..', 'claude-plugin'` | `'..', 'claude-plugin'` (unchanged: `app/main/..` is `app/`) — and `'./board/agentTools'` → `'../renderer/board/agentTools'`, `'./backend'` → `'./tools'` |
| `app/spike/run-ba.ts` | `'../../extension/src/store/…'` | `'../main/store/…'`; `PLUGIN_DIR` → `app/claude-plugin` |

`tsconfig.json` `include: ["app", "vitest.setup.ts"]`. `vitest.config.ts`
`include: ['app/**/*.test.{ts,tsx}']`. `app/spike/tsconfig.json` include →
`../main/store/*.ts`, `../shared/*.ts`.

Run: `npm run test:run > /tmp/t.log 2>&1; echo "tests=$?"; grep -E "Test Files|Tests " /tmp/t.log`
Expected: `tests=0`, `Tests  388 passed (388)`.
Run: `npm run typecheck > /tmp/tc.log 2>&1; echo "typecheck=$?"` — Expected `0`.

- [ ] **Step 3: Boot**

Run (background): `nvm use 24 && env -u ELECTRON_RUN_AS_NODE npm run dev > /tmp/foreman-dev.log 2>&1 &`
Run: `until curl -s --max-time 2 http://127.0.0.1:9222/json/list | grep -q '"title": "Foreman"'; do sleep 2; done; echo up`
Expected: `up` within 30 s. Screenshot through `cdp.mjs shot /tmp/t1.png`
(after the two-line title edit in Task 2 Step 6 — or `curl` the page title
now). The window shows the masthead reading `Project`, the banner
`The Foreman store is not running.` with Retry, five empty columns, Zilla
Slab rendering (fonts inline through the moved `tokens.css`).

- [ ] **Step 4: Commit twice**

```bash
git add app/main/store app/shared app/renderer/board app/renderer/styles app/claude-plugin app/main/tools.ts app/main/tools.test.ts app/main/claudePlugin.test.ts extension tsconfig.json vitest.config.ts app/spike
git commit -m "refactor: move store, board, styles and plugin under app/ (no behaviour change)

388 tests green at the same count. extension/ keeps only the host
adapters, which die in S3.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
git add package.json package-lock.json electron.vite.config.ts app/main/index.ts app/preload.ts app/renderer/index.html app/renderer/main.tsx app/renderer/host.ts .gitignore
git commit -m "feat(app): an Electron window over the moved board

ESM main with the SDK external, CJS preload so the renderer stays
sandboxed, CDP on 9222 in dev, single-instance lock, keys deleted on
the first line of main.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

**Risks:** `npm install electron` needs network; TCC may block the Electron
binary under `~/Documents` (launch from Terminal.app, as STATUS notes);
`noUnusedLocals` will flag any import the move orphaned — fix, do not disable.

---

### Task 2: The board over IPC

**Files:**
- Create: `app/shared/ipc.ts`, `app/main/ipc.ts`, `app/main/project.ts`,
  `app/main/settings.ts`, `app/renderer/global.d.ts`
- Modify: `app/preload.ts`, `app/main/index.ts`, `app/main/tools.ts`,
  `app/renderer/main.tsx`, `app/renderer/board/{foremanClient,agentSession,useAutopilot,useTickets,useTicketDetail}.ts`,
  `app/renderer/board/{TicketModal,IntakeDialog,BoardPanel}.tsx`,
  `.claude/skills/running-foreman/cdp.mjs` (title only)
- Delete: `app/renderer/host.ts`
- Tests: create `app/shared/ipc.test.ts`, `app/main/ipc.test.ts`,
  `app/main/project.test.ts`, `app/main/settings.test.ts`; rewrite
  `app/main/tools.test.ts`; adjust the eight board tests that fake the host;
  shrink `agentSession.test.ts`, `useAutopilot.test.ts`

**Interfaces:**

```ts
// app/shared/ipc.ts
export const CALL_CHANNEL = 'foreman:call';
export const CHANGED_CHANNEL = 'foreman:changed';
export type CallEnvelope = { ok: true; value: unknown } | { ok: false; error: string };
export type ChangedReason = 'store' | 'run_started' | 'run_settled' | 'autopilot';
export interface ChangedEvent { reason: ChangedReason; id?: string }
export interface ForemanBridge {
  call(name: string, args?: Record<string, unknown>): Promise<unknown>;
  onChanged(cb: (e: ChangedEvent) => void): () => void;
}
export interface RunEvent { at: string; kind: 'text' | 'tool'; summary: string }
export interface RunLog { role: RoleId | null; running: boolean; events: RunEvent[] }
export interface StartRunArgs { role: RoleId; id: string; attempt?: number; limit?: number }
export interface StartRunResult { started: boolean; reason?: string }
export interface ProjectInfo { path: string; name: string }
export function unwrap(env: CallEnvelope): unknown;          // throws new Error(env.error)

// app/main/tools.ts  (the old backend.ts, minus the host)
export const TOOL_DESCRIPTORS = [...] as const;              // same 14 names
export const WITHHELD_FROM_AGENTS = [...] as const;          // unchanged, both orders still asserted
export type ToolName = (typeof TOOL_DESCRIPTORS)[number]['name'];
export const MUTATING: ReadonlySet<ToolName>;                 // all but list_tickets, get_ticket, get_run_log
export interface ToolDeps { readRunLog(id: string): RunLog | Promise<RunLog> }   // Task 5 supplies the feed
export function createTools(workspacePath: string, deps?: Partial<ToolDeps>): ToolTable;
export type ToolTable = Record<ToolName, (args: Record<string, unknown>) => Promise<unknown>>;

// app/main/ipc.ts  (no electron import — tested plain)
export type Extra = Record<string, (args: Record<string, unknown>) => Promise<unknown>>;
export async function handleCall(tools: ToolTable, extra: Extra, name: string, args: Record<string, unknown>): Promise<CallEnvelope>;
export function isMutating(name: string): boolean;

// app/main/project.ts
export function projectFromArgs(argv: readonly string[], env: NodeJS.ProcessEnv): string | null;  // --project x | --project=x | FOREMAN_PROJECT; ~ expanded
export async function resolveProject(o: {
  argv: readonly string[]; env: NodeJS.ProcessEnv; remembered?: string;
  isDir(p: string): Promise<boolean>; pick(): Promise<string | null>;
}): Promise<string | null>;                                   // argv > remembered-if-still-a-dir > pick; null when pick cancels

// app/main/settings.ts
export interface Settings { autopilot: boolean; lastProject?: string }
export function readSettings(file: string): Settings;        // missing/corrupt → { autopilot: true }
export function writeSettings(file: string, s: Settings): void;

// app/renderer/board/foremanClient.ts
export function setForemanBridge(b: ForemanBridge | null): void;   // replaces setForemanServices
export function onChanged(cb: (e: ChangedEvent) => void): () => void;  // no-op unsubscribe without a bridge
// call(tool, args) → bridge.call(tool, args); every exported function keeps its signature
export async function getProject(): Promise<ProjectInfo>;
export async function getAutopilot(): Promise<boolean>;
export async function setAutopilot(on: boolean): Promise<void>;

// app/renderer/board/agentSession.ts  (shrinks to one call)
export async function startRole(role: RoleId, ticketId: string, opts?: { attempt?: number; limit?: number }): Promise<StartRunResult>;
export const startBA = (id: string) => startRole('ba', id);
// deleted: runRole, isRoleRunning, anyRoleRunning, roleRunningFor, the inFlight Set, ROLES, promptFor

// app/renderer/board/useAutopilot.ts
export function useAutopilot(): { auto: boolean; setAuto: (on: boolean) => void };
// app/renderer/board/useTickets.ts
export function useTickets(): { tickets: TicketRecord[]; error: string | null; reload: () => void };  // reloads on onChanged; pollInterval uses inFlight(record) only
// BoardPanel: prop `host` → `projectName: string`
```

Renderer consequences, stated once: `startRole` is now async (its first step is
`prepare_run`, a store write), so `TicketModal.tsx:142` and
`IntakeDialog.tsx:36` use `.then(r => r.started && …)`. Running state comes
from `ticket.run` in the record (`inFlight(record)`), written by `prepare_run`
before the session starts and cleared in `finally`, and `foreman:changed`
fires on both, so the module-level Set and `roleRunningFor` go.
`onError`/`onSettled` go; a settle arrives as a push.

- [ ] **Step 1: Failing tests**

`app/shared/ipc.test.ts`: `unwrap({ ok: false, error: 'id is required' })`
throws with message `id is required`; `unwrap({ ok: true, value: 1 })` is `1`.

`app/main/ipc.test.ts` (`// @vitest-environment node`, `createTools(mkdtemp)`):
`handleCall(tools, {}, 'get_ticket', {})` resolves `{ ok: false, error: 'id is required' }`
(a value, not a rejection); unknown name → `{ ok: false, error: 'Unknown tool: nope' }`;
an `extra` handler wins over nothing and is called with args;
`isMutating('create_ticket')` true, `isMutating('list_tickets')` false,
`isMutating('get_run_log')` false.

`app/main/project.test.ts`: `--project /x`, `--project=/x`, `FOREMAN_PROJECT`,
`~/x` expands; `resolveProject` prefers argv, then remembered only when
`isDir` is true, then `pick()`; returns `null` when `pick` returns null and
never calls `pick` when argv is set.

`app/main/settings.test.ts`: missing file → `{ autopilot: true }`; corrupt
JSON → `{ autopilot: true }`; round trip preserves `lastProject`.

`app/main/tools.test.ts`: the existing 19 over `createTools(root)` instead of
`activate(...)`; drop the two `registerMcpTools` assertions; add
`MUTATING` excludes exactly `list_tickets`, `get_ticket`, `get_run_log`.

`foremanClient.test.ts`: `toHaveBeenCalledWith('list_tickets', {})` (prefix
gone); `setForemanBridge(null)` → `ForemanBackendUnavailable`.

`agentSession.test.ts` (6 remain): `startRole('engineer','FM-003',{attempt:1,limit:3})`
calls `call('start_run', { role: 'engineer', id: 'FM-003', attempt: 1, limit: 3 })`;
the bridge's `{ started: false, reason }` is returned verbatim; throws
`ForemanBackendUnavailable` with no bridge. The two `provider === 'claude-code'`
tests are **replaced in Task 4** by runner tests on the env and options; say
so in a comment at the top of the file so the guard is not thought lost.

`useAutopilot.test.ts` (2): initial state from `get_autopilot`; `setAuto(false)`
calls `set_autopilot { on: false }`. `useTickets.test.ts`: a fake bridge
exposing `emit(e)`; emitting `{ reason: 'store' }` triggers a reload.

- [ ] **Step 2: Run; expect import failures**

Run: `npm run test:run -- app/shared/ipc.test.ts app/main > /tmp/t.log 2>&1; echo "tests=$?"`
Expected: non-zero; `unwrap`, `handleCall`, `createTools` are not exported.

- [ ] **Step 3: Main side**

`tools.ts`: keep every handler body; `createTools(root, deps)` returns the
object `activate` used to return under `methods`; `get_run_log` becomes
`deps.readRunLog(id)` merged with the record (default dep returns
`{ role: null, running: false, events: [] }` until Task 5). `ipc.ts`:
`handleCall` looks up `extra[name] ?? tools[name]`, awaits, wraps; a throw
becomes `{ ok: false, error: (e as Error).message }`.

`index.ts` wiring (no decisions here):

```ts
const settingsFile = path.join(app.getPath('userData'), 'settings.json');
const project = await resolveProject({
  argv: process.argv, env: process.env, remembered: readSettings(settingsFile).lastProject,
  isDir: async (p) => (await stat(p).catch(() => null))?.isDirectory() ?? false,
  pick: async () => (await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })).filePaths[0] ?? null,
});
if (!project) { app.quit(); return; }
writeSettings(settingsFile, { ...readSettings(settingsFile), lastProject: project });
const tools = createTools(project);
const notify = (e: ChangedEvent) => BrowserWindow.getAllWindows().forEach((w) => w.webContents.send(CHANGED_CHANNEL, e));
const extra: Extra = {
  get_project: async () => ({ path: project, name: path.basename(project) }),
  get_autopilot: async () => readSettings(settingsFile).autopilot,
  set_autopilot: async ({ on }) => { writeSettings(settingsFile, { ...readSettings(settingsFile), autopilot: Boolean(on) }); notify({ reason: 'autopilot' }); },
  start_run: async () => ({ started: false, reason: 'Runs are not wired yet.' }),   // Task 5
};
ipcMain.handle(CALL_CHANNEL, async (_e, name: string, args: Record<string, unknown> = {}) => {
  const env = await handleCall(tools, extra, name, args);
  if (env.ok && isMutating(name)) notify({ reason: 'store', id: typeof args.id === 'string' ? args.id : undefined });
  return env;
});
```

- [ ] **Step 4: Preload and the window type**

```ts
// app/preload.ts
import { contextBridge, ipcRenderer } from 'electron';
import { CALL_CHANNEL, CHANGED_CHANNEL, unwrap, type ForemanBridge, type ChangedEvent } from './shared/ipc';
const bridge: ForemanBridge = {
  call: async (name, args = {}) => unwrap(await ipcRenderer.invoke(CALL_CHANNEL, name, args)),
  onChanged: (cb) => {
    const l = (_e: unknown, ev: ChangedEvent) => cb(ev);
    ipcRenderer.on(CHANGED_CHANNEL, l);
    return () => ipcRenderer.removeListener(CHANGED_CHANNEL, l);
  },
};
contextBridge.exposeInMainWorld('foreman', bridge);
```

`app/renderer/global.d.ts`: `interface Window { foreman?: ForemanBridge }`.
The unsubscribe must work: React StrictMode mounts twice in dev.

- [ ] **Step 5: Renderer cutover**

`setForemanServices` → `setForemanBridge` in `foremanClient.ts` and the eight
tests (`sed`); `call()` becomes `bridge.call(tool, args)`; `main.tsx` sets
`setForemanBridge(window.foreman ?? null)` and renders `App` =
`useProject` (one `get_project` call) + `useTickets()` + `useAutopilot()` →
`BoardPanel projectName=…`. `useTickets` subscribes `onChanged` → `reload`.
Delete `app/renderer/host.ts`.

- [ ] **Step 6: Run, typecheck, live**

Run: `npm run test:run > /tmp/t.log 2>&1; echo "tests=$?"; grep -E "Tests " /tmp/t.log; npm run typecheck > /tmp/tc.log 2>&1; echo "typecheck=$?"`
Expected: both `0`. Record the test count (expected ≈ 388 − 21 + 6 − 4 + 2 + ~14 new).

Edit `cdp.mjs`: `t.title === 'Foreman'`; `OPEN_BOARD` waits for
`.foreman-root` only (no gutter button). Then:

Run (background): `FOREMAN_PROJECT=~/foreman-demo env -u ELECTRON_RUN_AS_NODE npm run dev > /tmp/foreman-dev.log 2>&1 &`
Run: `node .claude/skills/running-foreman/cdp.mjs open-board /tmp/t2.png`
Expected: `{ ok: true, tickets: 2, malformed: 0, banner: null, stamps: [...] }`;
masthead `foreman-demo`; FM-001 at Review, FM-002 at Dev; Auto on.
Then from Bash: `mkdir -p ~/foreman-demo/.foreman/FM-003 && printf -- '---\nid: FM-003\ntitle: Seeded from Bash\nstage: intake\ncreated: 2026-09-04T09:00:00.000Z\nupdated: 2026-09-04T09:00:00.000Z\ngates: {}\nretry:\n  attempt: 0\n  limit: 3\n---\n\nSeeded.\n' > ~/foreman-demo/.foreman/FM-003/ticket.md`
— appears within 15 s (poll). Click `New ticket` in the window: FM-004 appears
immediately (push). Open FM-004 and press `Run BA`: the modal's error line
reads `Runs are not wired yet.` Remove FM-003 and FM-004 afterwards
(`rm -r` from Bash) so the demo stays at two tickets.

- [ ] **Step 7: Commit**

```bash
git add app/shared/ipc.ts app/shared/ipc.test.ts app/main app/preload.ts app/renderer .claude/skills/running-foreman/cdp.mjs
git commit -m "feat(app): the board over one IPC channel

foreman:call carries every store tool with an error envelope;
foreman:changed pushes store writes so the board reloads without
waiting for the poll. Project from --project, then memory, then one
dialog. The test seam is a settable bridge, as before.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

**Risks:** `TicketModal.test.tsx` (28) and `IntakeDialog.test.tsx` fake
`sendPrompt` to test running state; they switch to a `start_run` fake plus a
record carrying `run`. Budget the afternoon. The first-launch dialog blocks a
CDP session: the skill always passes `FOREMAN_PROJECT`.

---

### Task 3: Vendored helpers and NOTICE

**Files:**
- Create: `app/main/session/vendor/{abnormalExit,streamStallWatchdog,subagentDrain,resultChunkUtils,streamClosedRecovery,spawnCrashDiagnostics}.ts`,
  `app/main/session/vendor/claudeConfigDir/index.ts`,
  `app/main/session/vendor/claudeKeychain/index.ts`,
  `app/main/session/vendor/README.md`, the three upstream tests that import
  only vitest and their sibling (`streamStallWatchdog`, `subagentDrain`,
  `streamClosedRecovery`) as `app/main/session/vendor/<name>.test.ts`
- Modify: `NOTICE`

Source: `~/Documents/GitHub/nimbalyst-latest/packages/runtime/src/ai/server/providers/claudeCode/`
at upstream `f9f0232` (2026-09-03). Copied **verbatim**; the two env names
`NIMBALYST_CC_STREAM_STALL_MS` / `NIMBALYST_CC_SHELL_DRAIN_MS` stay so the diff
against upstream stays empty (the runner passes explicit numbers). Not copied,
by decision: `sdkOptionsBuilder.ts` (welded to Electron `app`, a deps store,
effort levels), `cliPathResolver.ts` (electron-only import); their rules are
re-expressed in `session/env.ts`, which the spike already proved.

`README.md` (five lines): what is verbatim, the upstream path and commit, and
`diff -r <upstream> app/main/session/vendor` as the way to check drift when
the SDK is bumped.

`NOTICE`, Nimbalyst section, add: "The following files under
`app/main/session/vendor/` are copied from Nimbalyst
(`packages/runtime/src/ai/server/providers/claudeCode/`, commit f9f0232,
2026-09-03) under the MIT licence above:" and the eight paths.

- [ ] **Step 1: Copy and test**

Run: `npm run test:run > /tmp/t.log 2>&1; echo "tests=$?"; grep -E "Tests " /tmp/t.log; npm run typecheck > /tmp/tc.log 2>&1; echo "typecheck=$?"`
Expected: both `0`; test count rises by the vendored tests (record it).
If a copied test imports a Nimbalyst `test-utils` helper, drop that test file
rather than editing it.

- [ ] **Step 2: Commit**

```bash
git add app/main/session/vendor NOTICE
git commit -m "chore(session): vendor Nimbalyst's claudeCode helpers (MIT, f9f0232)

abnormalExit, streamStallWatchdog, subagentDrain, resultChunkUtils,
streamClosedRecovery, spawnCrashDiagnostics, claudeConfigDir,
claudeKeychain — verbatim, listed in NOTICE, diffable against upstream.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 4: Roles, env, per-role MCP server, feed, runner — and the plugin rename

**Files:**
- Create: `app/main/session/{roles,env,server,feed,runner}.ts` and
  `{roles,env,server,feed,runner}.test.ts`
- Modify: `app/claude-plugin/agents/{ba,engineer,qa}.md` (frontmatter tools
  `mcp__nimbalyst-foreman__foreman_<t>` → `mcp__foreman__<t>`),
  `app/main/store/runLog.ts` (`summarise` matches `/^mcp__foreman__([a-z_]+)$/`)
  and `runLog.test.ts`, `app/main/claudePlugin.test.ts` (asserts against
  `ROLES`), `app/spike/run-ba.ts` (header comment: it keeps the old names by
  design as the S1 record; it is deleted in S3)
- Delete: `app/renderer/board/agentTools.ts`

**Interfaces:**

```ts
// roles.ts
export type StoreToolName = Extract<ToolName, 'list_tickets' | 'get_ticket' | 'write_requirements' | 'ask_question' | 'write_impl_notes' | 'write_test_report'>;
export const MCP_SERVER = 'foreman';
export const mcpToolName = (t: StoreToolName) => `mcp__${MCP_SERVER}__${t}` as const;
export const DEFAULT_MODEL = 'claude-fable-5-1[1m]';
export interface RoleSpec {
  id: RoleId; agent: `foreman:${RoleId}`; label: string; model: string;
  natives: readonly string[]; storeTools: readonly StoreToolName[]; maxTurns: number;
}
export const ROLES: Record<RoleId, RoleSpec>;
//  ba:       natives Read, Grep, Glob;                 store list_tickets, get_ticket, write_requirements, ask_question; maxTurns 60
//  engineer: natives Read, Grep, Glob, Edit, Write, Bash; store list_tickets, get_ticket, write_impl_notes;             maxTurns 200
//  qa:       natives Read, Grep, Glob, Write, Bash;    store list_tickets, get_ticket, write_test_report;               maxTurns 150
export function allowedTools(role: RoleId): string[];                       // natives + mcpToolName(each storeTool)
export function promptFor(role: RoleId, ticketId: string, o?: { attempt?: number; limit?: number }): string;  // the verbatim sentences
export function assertWithheldNeverGranted(): void;                        // throws if any storeTools ∩ WITHHELD_FROM_AGENTS; called at module load

// env.ts
export const STRIPPED_KEYS = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'] as const;
export function withoutKeys(env: NodeJS.ProcessEnv): Record<string, string>;
export async function loginShellEnv(exec?: ExecFn, shell?: string): Promise<Record<string, string>>;   // memoised; the spike's function
export function buildSpawnEnv(processEnv: NodeJS.ProcessEnv, shellEnv: Record<string, string>, role: RoleId): Record<string, string>;
//  sets CLAUDE_CODE_ENTRYPOINT=cli, CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT=0, DISABLE_AUTOUPDATER=1, DISABLE_UPDATES=1, FOREMAN_ROLE=<role>; PATH from the shell; throws KeySurvivedError
export function nativeBinaryPath(o: { packaged: boolean; resourcesPath: string; platform: NodeJS.Platform; arch: string; resolve(spec: string): string }): string;
export function pluginDir(o: { packaged: boolean; resourcesPath: string; appPath: string }): string;

// server.ts
export interface RoleToolDef { name: StoreToolName; description: string; shape: ZodRawShape; handler(args: unknown): Promise<CallToolResult> }
export function roleToolDefinitions(role: RoleId, tools: ToolTable): RoleToolDef[];   // zod shapes from the spike; handlers call tools[name]; errors → isError
export function createRoleServer(role: RoleId, tools: ToolTable): McpSdkServerConfigWithInstance;

// feed.ts
export class Feed {
  start(ticketId: string, role: RoleId): void;   // current → last
  push(ticketId: string, ev: RunEvent): void;    // ring of FEED_LIMIT
  end(ticketId: string): void;
  read(ticketId: string): RunLog;                // current while running, else last
}

// runner.ts
export interface RunRequest { role: RoleId; ticketId: string; cwd: string; attempt?: number; limit?: number }
export interface RunnerDeps {
  query: typeof query;                                          // injectable; tests pass a scripted async iterable
  server(role: RoleId): McpSdkServerConfigWithInstance;
  env(role: RoleId): Promise<Record<string, string>>;
  binary: string; pluginDir: string;
  onEvent(ticketId: string, ev: RunEvent): void;
  onInit?(ticketId: string, m: SDKSystemMessage): void;         // model, apiKeySource, mcp_servers, plugins
  log(line: string): void;
  stallMs?: number;                                             // DEFAULT_STREAM_STALL_MS
  timeBoxMs?: number;                                           // 30 min
  hooks?: Options['hooks'];                                     // Task 7 diagnostic
}
export type RunStatus = 'success' | 'error' | 'stalled' | 'time_boxed' | 'crashed' | 'auth';
export interface RunOutcome { status: RunStatus; sessionId?: string; error?: string; model?: string; turns?: number; costUsd?: number }
export function buildOptions(req: RunRequest, deps: RunnerDeps, env: Record<string, string>): Options;   // pure
export async function run(req: RunRequest, deps: RunnerDeps): Promise<RunOutcome>;                       // never throws for a run failure
```

`buildOptions` returns exactly: `cwd, env, pathToClaudeCodeExecutable,
plugins: [{ type: 'local', path }], mcpServers: { foreman }, strictMcpConfig: true,
agent: ROLES[role].agent, model: ROLES[role].model, allowedTools: allowedTools(role),
permissionMode: 'default', canUseTool (deny with a message; never waits),
settingSources: ['project'], maxTurns, stderr, hooks`.

`run()` iterates the query with `raceNextChunkWithStallWatchdog` from the
vendor folder (`watchdogActive` from `shouldArmStreamStallWatchdog`); on
`assistant` → `eventsFromAssistant` → `onEvent`; on `system/init` → `onInit`;
on `result` → outcome from `subtype`/`is_error`; on stall or time box →
`q.interrupt()` and the matching status; on iterator error →
`classifyAbnormalChildExit` → `crashed`; `isAuthenticationSummary(...)` →
`auth`.

- [ ] **Step 1: Failing tests** (`// @vitest-environment node` on all five)

`roles.test.ts`: `allowedTools('ba')` equals
`['Read','Grep','Glob','mcp__foreman__list_tickets','mcp__foreman__get_ticket','mcp__foreman__write_requirements','mcp__foreman__ask_question']`;
engineer and qa likewise; no role's `allowedTools` contains any
`WITHHELD_FROM_AGENTS` name as a suffix; QA has no `Edit`; BA has no `Write`,
`Edit`, `Bash`; every role's `model` is a non-empty string and equals
`DEFAULT_MODEL` today; `promptFor('engineer','FM-003',{attempt:1,limit:3})` is
`QA failed Foreman ticket FM-003 on attempt 1 of 3. Fix it.`; no prompt
contains `subagent`.

`env.test.ts`: `buildSpawnEnv({ ANTHROPIC_API_KEY: 'sk', PATH: '/usr/bin' }, { PATH: '/opt/homebrew/bin:/usr/bin' }, 'qa')`
has no `ANTHROPIC_API_KEY`, `PATH` is the shell's, `CLAUDE_CODE_ENTRYPOINT`
is `cli`, `FOREMAN_ROLE` is `qa`, `CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT` is `0`;
a key in the **shell** env is stripped too; `nativeBinaryPath({ packaged: true, resourcesPath: '/R', platform: 'darwin', arch: 'arm64', resolve })`
is `/R/app.asar.unpacked/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude`
and `resolve` is not called; dev path is whatever `resolve` returns;
`pluginDir({ packaged: false, appPath: '/repo' })` is `/repo/app/claude-plugin`,
packaged is `/R/claude-plugin`.

`server.test.ts`: `roleToolDefinitions('ba', fakeTools).map(d => d.name)`
equals `ROLES.ba.storeTools`; the `write_requirements` handler with
`{ id: 'FM-001', completeness: 'blocked', criteria: [] }` returns `isError: true`
and did not call the table; `createRoleServer('qa', tools).name === 'foreman'`.

`feed.test.ts`: keeps the last 60 of 70 pushes; `read` reports `running: true`
between `start` and `end` and `false` after, still returning the events; a
second `start` rotates and `read` shows the new run.

`runner.test.ts` (fake `query` returning a scripted async iterable with an
`interrupt` spy): `buildOptions` — `env` has neither key, `agent` is
`foreman:ba`, `strictMcpConfig` is `true`, `settingSources` equals
`['project']`, `allowedTools` equals `allowedTools('ba')`, `mcpServers` has
exactly the key `foreman`, `model` equals `ROLES.ba.model`,
`await canUseTool('WebFetch', {}, {...})` resolves `{ behavior: 'deny', message: expect.stringContaining('WebFetch') }`;
`run` — an assistant `tool_use Edit {file_path:'README.md'}` yields
`onEvent('FM-001', { kind: 'tool', summary: 'Editing README.md', at })`;
`result success` → `{ status: 'success', sessionId: 's1' }`;
`result error_max_turns` → `status: 'error'`; a stream that never yields
(fake timers, `stallMs: 1000`) → `status: 'stalled'` and `interrupt` called
once; iterator rejecting with `exited with code 139` → `status: 'crashed'`.

`claudePlugin.test.ts`: per role, the frontmatter `tools:` as a set equals
`new Set(allowedTools(role))`; no file under `app/claude-plugin` contains
`nimbalyst-foreman`. Drop the manifest test (no manifest). Delete the
`agentTools` imports.

`runLog.test.ts`: `summarise('mcp__foreman__get_ticket', {}, base)` is
`Reading the ticket`.

- [ ] **Step 2: Run; expect failures**

Run: `npm run test:run -- app/main/session app/main/claudePlugin.test.ts app/main/store/runLog.test.ts > /tmp/t.log 2>&1; echo "tests=$?"`
Expected: non-zero; modules not found.

- [ ] **Step 3: Implement** — `roles.ts`, `env.ts` (lift the spike's
`loginShellEnv`, `withoutKeys`, binary resolution), `server.ts` (lift the
spike's zod shapes; add `write_impl_notes` and `write_test_report` shapes from
`TOOL_DESCRIPTORS`), `feed.ts`, `runner.ts`; the three agent frontmatters;
`summarise`; delete `agentTools.ts`.

- [ ] **Step 4: Run, typecheck, commit**

Run: `npm run test:run > /tmp/t.log 2>&1; echo "tests=$?"; grep -E "Tests " /tmp/t.log; npm run typecheck > /tmp/tc.log 2>&1; echo "typecheck=$?"`
Expected: both `0`.

```bash
git add app/main/session app/claude-plugin app/main/claudePlugin.test.ts app/main/store/runLog.ts app/main/store/runLog.test.ts app/renderer/board app/spike/run-ba.ts
git commit -m "feat(session): roles, per-role MCP servers, the runner

A role's server exposes exactly its store tools; construction is the
boundary, WITHHELD_FROM_AGENTS the assertion. The role runs as the
main-thread agent with an explicit model, strict MCP config, and an
env with no API key in it. Plugin tools renamed to mcp__foreman__*.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

**Risks:** `tool()`'s zod typing against root zod 4 versus the SDK's vendored
zod compiled in the spike; keep every shape in `server.ts`. `Options['hooks']`
callbacks are `(input, toolUseID, { signal }) => Promise<HookJSONOutput>`.

---

### Task 5: Runs in main, `start_run` for real, the feed through `get_run_log`, live BA

**Files:**
- Create: `app/main/runs.ts`, `app/main/runs.test.ts`
- Modify: `app/main/index.ts` (wire `Feed`, `createRoleServer`, `run`,
  `createRuns`; real `start_run`; `get_run_log` through the feed),
  `app/main/tools.ts` (`get_run_log` merges `deps.readRunLog(id)` with the
  record: `role` from `ticket.run ?? runs[last]`, `running: Boolean(ticket.run)`),
  `app/main/store/runLog.ts` (keep `RunEvent` re-export, `FEED_LIMIT`,
  `summarise`; add `eventsFromAssistant`; delete `projectDirName`,
  `eventsFromLines`, `readRunLog`, `RunLogSource`), `runLog.test.ts`

**Interfaces:**

```ts
// runLog.ts
export function eventsFromAssistant(message: { content: ReadonlyArray<{ type: string; text?: string; name?: string; input?: unknown }> }, at: string, base: string): RunEvent[];

// runs.ts
export interface RunsDeps {
  tools: ToolTable;                             // prepare_run / finish_run through the same table the panel uses
  runner(req: RunRequest): Promise<RunOutcome>;
  feed: Feed;
  notify(e: ChangedEvent): void;
  log(line: string): void;
}
export interface Runs {
  start(a: StartRunArgs): Promise<StartRunResult>;   // guard `${role}:${id}`; prepare_run → notify(run_started) → runner (not awaited) → finish_run(sessionId) in finally → notify(run_settled)
  runningFor(id: string): RoleId | null;
  anyRunning(): boolean;
  onSettled(cb: (id: string, role: RoleId, o: RunOutcome) => void): () => void;
  idle(): Promise<void>;                             // resolves when nothing is in flight
}
export function createRuns(deps: RunsDeps): Runs;
```

- [ ] **Step 1: Failing tests** (`// @vitest-environment node`)

`runs.test.ts` (fake runner gated by a released promise; `tools = createTools(mkdtemp root)`;
a seeded FM-001): `prepare_run` is recorded before the runner is called
(`ticket.run.role === 'engineer'` while gated) and `finish_run` after, with
`runs[0].session_id === 'sess-7'` read back from the ticket file; the run is
closed when the runner rejects; a second `start` for the same `(role, id)`
returns `{ started: false, reason: 'Engineer is already running on FM-001.' }`;
another ticket is independent; `runningFor`/`anyRunning` flip; `notify`
receives `run_started` then `run_settled` with the id; `onSettled` fires once
with the outcome; `feed.read(id).running` is true during and false after;
`idle()` resolves after release.

`runLog.test.ts`: the four `readRunLog` file tests become three
`eventsFromAssistant` tests on message objects (tool and text events with
`at`; `ToolSearch` skipped; text clipped at 120).

- [ ] **Step 2: Run; expect failures.** Run: `npm run test:run -- app/main/runs.test.ts app/main/store/runLog.test.ts > /tmp/t.log 2>&1; echo "tests=$?"` — non-zero.

- [ ] **Step 3: Implement**, then wire `index.ts`:

```ts
const feed = new Feed();
const shellEnv = loginShellEnv();                      // once, at startup, like Nimbalyst
const deps: RunnerDeps = {
  query, server: (role) => createRoleServer(role, tools),
  env: async (role) => buildSpawnEnv(process.env, await shellEnv, role),
  binary: nativeBinaryPath({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, platform: process.platform, arch: process.arch, resolve: createRequire(import.meta.url).resolve }),
  pluginDir: pluginDir({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() }),
  onEvent: (id, ev) => feed.push(id, ev),
  onInit: (id, m) => log(`[run ${id}] init model=${m.model} auth=${m.apiKeySource} mcp=${m.mcp_servers.map((s) => s.name).join(',')} plugins=${m.plugins.map((p) => p.name).join(',')}`),
  log,
};
const runs = createRuns({ tools, runner: (req) => run(req, deps), feed, notify, log });
extra.start_run = (a) => runs.start(a as StartRunArgs);
const tools = createTools(project, { readRunLog: (id) => feed.read(id) });   // declared before deps; order matters
```

- [ ] **Step 4: Run, typecheck, live BA**

Run: the full suite and typecheck as before — both `0`.

Live: `FOREMAN_PROJECT=~/foreman-demo` dev run; `cdp.mjs open-board`; click
`New ticket`, title `Add a footer with the app name and the year`, and watch
without touching anything: the modal's button flips to `BA running…` at once
(push), the Activity section fills within 3 s of each tool call, and the
ticket lands at Dev with `PASS auto` — or holds at BA with questions, which is
also a pass (S1 run 4 did the same). `/tmp/foreman-dev.log` shows the init
line with `auth=none`, `mcp=foreman`, `plugins=foreman`, and the model.
Record the model string the init reports.

- [ ] **Step 5: Commit**

```bash
git add app/main/runs.ts app/main/runs.test.ts app/main/index.ts app/main/tools.ts app/main/tools.test.ts app/main/store/runLog.ts app/main/store/runLog.test.ts
git commit -m "feat(main): runs — prepare, run, finish, and the feed from the stream

One run per role and ticket, bracketed by prepare_run and finish_run
in main. The activity feed is a ring per ticket fed by the SDK
messages; get_run_log answers from it, so nothing reads ~/.claude.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

**Risks:** the dev plugin path — the init line's `plugins=` is the check; if it
is empty, `pluginDir` is wrong, not the plugin.

---

### Task 6: The autopilot in main; Engineer and QA live; the forced FAIL loop

**Files:**
- Create: `app/main/autopilot.ts`, `app/main/autopilot.test.ts`
- Modify: `app/shared/autopilot.ts` (async `tick`; delete `readAuto`,
  `writeAuto`, `AUTO_KEY`, the `ForemanStorage` import),
  `app/shared/autopilot.test.ts` (`await tick`), `app/main/index.ts`

**Interfaces:**

```ts
// shared/autopilot.ts
export async function tick(records: TicketRecord[], start: (role: RoleId, id: string, opts: RunOptions) => boolean | Promise<boolean>, nowMs?: number): Promise<Started[]>;
// the BUILDING serialisation is unchanged until 8b

// main/autopilot.ts
export interface AutopilotDeps {
  list(): Promise<TicketRecord[]>;
  start(role: RoleId, id: string, opts: RunOptions): Promise<boolean>;   // runs.start(...).then(r => r.started)
  read(): boolean; write(on: boolean): void;                             // settings.autopilot
  notify(e: ChangedEvent): void;
  log(line: string): void;
  intervalMs?: number;      // 15 000
  debounceMs?: number;      // 250
  timers?: { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout };
}
export interface Autopilot { tick(): Promise<Started[]>; schedule(): void; isOn(): boolean; setOn(on: boolean): void; arm(): void; stop(): void }
export function createAutopilot(deps: AutopilotDeps): Autopilot;
```

Triggers: `schedule()` after every mutating IPC call and every `run_settled`;
`arm()` starts the backstop interval; `tick()` is re-entrancy-guarded (a
`schedule` during a tick queues exactly one more).

- [ ] **Step 1: Failing tests** (`// @vitest-environment node`, fake timers
via injected `timers`): starts Engineer for a Dev ticket on `tick()`; starts
nothing when off; `setOn(true)` ticks immediately and writes the setting;
two `schedule()` calls within the debounce tick once; the interval ticks after
`intervalMs`; a record carrying `run` prevents a second Engineer/QA start
(the shared serialisation); `stop()` clears the interval; a `start` that
rejects is logged and the tick still resolves; `notify({ reason: 'autopilot' })`
on toggle.

- [ ] **Step 2: Run; expect failures.**

- [ ] **Step 3: Implement**; wire `index.ts`: create after the project resolves,
`set_autopilot` becomes `autopilot.setOn(on)`, `get_autopilot` → `isOn()`,
`runs.onSettled(() => autopilot.schedule())`, `schedule()` after a mutating
call, `arm()` once the window exists, `before-quit` → `stop()` then
`Promise.race([runs.idle(), sleep(5000)])`.

- [ ] **Step 4: Run, typecheck** — both `0`.

- [ ] **Step 5: Live to Review, unattended**

Reset the demo first so the trace is reproducible:
`cd ~/foreman-demo && git checkout README.md && rm -rf .foreman` (both are
untracked or a leftover edit; FM-001/FM-002 are recorded in STATUS already).
Dev run, Auto on, `New ticket` with `Add a footer with the app name and the
year`, then hands off. Expected within ~10 minutes: BA → Dev → Engineer →
QA → Review, the board moving on its own, `retry.attempt` 0. Close the window
mid-Engineer (Cmd-W, not Cmd-Q); the dock icon stays; reopen from the dock:
the run continued and the feed shows it.

Forced FAIL: on a fresh ticket at Dev, after Engineer finishes and before QA
picks it up is too narrow a window, so instead write the failing report
through the store once QA has passed:
`npx tsx -e "import('./app/main/store/ticketStore.ts').then(m => m.writeTestReport(process.env.HOME + '/foreman-demo', 'FM-002', { verdict: 'FAIL', results: [{ id: 'AC-1', status: 'failed', evidence: 'forced for the loop check' }] }))"`
— the autopilot re-runs Engineer with the `attempt 1 of 3` prompt (the feed's
first text line and the main log both show it), then QA; `retry.attempt`
increments; when QA passes, Review. Record wall-clock times in STATUS.

- [ ] **Step 6: Commit**

```bash
git add app/main/autopilot.ts app/main/autopilot.test.ts app/shared/autopilot.ts app/shared/autopilot.test.ts app/main/index.ts
git commit -m "feat(main): the autopilot lives in main and outlives the window

Ticks on store writes, run settles, and a 15 s backstop; one tick at a
time; engineer and qa still one at a time until 8b.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

**Risks:** `before-quit` waiting on a long run — capped at 5 s; the runner's
interrupt is the cleanup, and the store's staleness rule already covers a run
record left open.

---

### Task 7: The guard's `agent_type`, `FOREMAN_ROLE`, denials seen live

The plugin guard's QA rule keys on `agent_type: 'foreman:qa'` in the
PreToolUse payload. For a main-thread agent that field is unverified. Two
changes, then a live check that records which branch fires.

**Files:**
- Modify: `app/claude-plugin/hooks/guard-store.sh` (QA block becomes
  `if [ "$(field agent_type)" = "foreman:qa" ] || [ "${FOREMAN_ROLE:-}" = "qa" ]`;
  hook commands are children of the CLI and inherit the spawn env),
  `app/main/claudePlugin.test.ts` (+1: the guard names `FOREMAN_ROLE`),
  `app/main/session/runner.ts` (`FOREMAN_DIAG_HOOKS=1` adds a `PreToolUse`
  callback that logs `tool_name` and `agent_type` for the first three calls
  and returns `{}`), `STATUS.md`

- [ ] **Step 1: Test, then guard edit.** Run the plugin tests — green.

- [ ] **Step 2: Live QA with the diagnostic on.** `FOREMAN_DIAG_HOOKS=1` dev
run; let QA run on a ticket at QA stage; the main log shows
`agent_type=<value or absent>`. Then two denials: (a) the plugin guard —
QA attempting a non-test `Write` (a natural run usually tries one; if not,
seed a criterion that can only pass by editing source) shows the deny reason
in the feed as a tool result error and the report marks the criterion
`not_verified`; (b) `canUseTool` — a scratch run with `Glob` removed from
QA's natives; the result message's `permission_denials` lists it and the run
does not hang. Restore the natives.

- [ ] **Step 3: Record and commit.** STATUS gets one paragraph: which branch
fired, and whether `agent_type` is set for a main-thread agent.

```bash
git add app/claude-plugin/hooks/guard-store.sh app/main/claudePlugin.test.ts app/main/session/runner.ts STATUS.md
git commit -m "fix(plugin): the QA rule also keys on FOREMAN_ROLE

agent_type is a subagent field; the role is now the session. The
runner sets FOREMAN_ROLE in the spawn env and the guard reads either.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 8: The dev loop — skill, verify.sh, graph, STATUS

**Files:**
- Modify: `.claude/skills/running-foreman/SKILL.md` (rewrite the quick
  reference for this repo: `nvm use 24`; `pkill -f "electron-vite dev"` and
  wait; `FOREMAN_PROJECT=~/foreman-demo nohup env -u ELECTRON_RUN_AS_NODE npm run dev > /tmp/foreman-dev.log 2>&1 &`;
  wait for `"title": "Foreman"` on 9222; `cdp.mjs open-board`; traps table
  trimmed to `ELECTRON_RUN_AS_NODE`, single instance, TCC, slow hydrate; the
  headless section marked "removed in S3 — use the app"),
  `.claude/hooks/verify.sh` (`git status --porcelain -- app extension`),
  `STATUS.md` ("Verified live for S2": a table of BA / Engineer / QA / FAIL
  loop / window closed mid-run / agent_type / model per role / test count;
  the "Start here" block rewritten for the new dev loop; phase table S2
  complete)
- Run: `graphify update .`

- [ ] **Step 1: Edit, run the skill's quick reference end to end from a cold start, commit.**

```bash
git add .claude/skills/running-foreman/SKILL.md .claude/hooks/verify.sh STATUS.md
git commit -m "docs: S2 dev loop and live record

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 9: Packaging

**Files:**
- Create: `electron-builder.yml`, `build/entitlements.mac.plist`
- Modify: `package.json` (`dist` script already present), `STATUS.md`

`electron-builder.yml`:

```yaml
appId: com.foreman.app
productName: Foreman
directories: { output: dist }
files: ['out/**', 'package.json']
asar: true
asarUnpack:
  - 'node_modules/@anthropic-ai/**/*'
  - 'node_modules/**/*.node'
extraResources:
  - { from: app/claude-plugin, to: claude-plugin }
  - { from: 'node_modules/@anthropic-ai/claude-agent-sdk-darwin-${arch}', to: 'app.asar.unpacked/node_modules/@anthropic-ai/claude-agent-sdk-darwin-${arch}' }
mac:
  target: [dmg, dir]
  category: public.app-category.developer-tools
  hardenedRuntime: true
  entitlements: build/entitlements.mac.plist
  entitlementsInherit: build/entitlements.mac.plist
  identity: null
```

`entitlements.mac.plist`: `allow-jit`, `allow-unsigned-executable-memory`,
`disable-library-validation`, `allow-dyld-environment-variables`, `inherit`,
`files.user-selected.read-write`, `network.client` — Nimbalyst's set minus
`network.server` and `audio-input`.

- [ ] **Step 1: Build and check**

Run: `npm run dist > /tmp/dist.log 2>&1; echo "dist=$?"`
Run: `ls -l dist/mac-arm64/Foreman.app/Contents/Resources/app.asar.unpacked/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude dist/mac-arm64/Foreman.app/Contents/Resources/claude-plugin/hooks/guard-store.sh`
Expected: both present and `-rwxr-xr-x`.

- [ ] **Step 2: Run the packaged app**

Run: `open dist/mac-arm64/Foreman.app --args --project ~/foreman-demo`
(if Gatekeeper refuses: `xattr -dr com.apple.quarantine dist/mac-arm64/Foreman.app`).
Create a ticket; BA runs; the ticket reaches Dev. STATUS records it, with the
DMG size.

- [ ] **Step 3: Commit**

```bash
git add electron-builder.yml build package.json STATUS.md
git commit -m "build: unsigned mac DMG with the SDK binary and plugin outside the asar

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

**Risks:** electron-builder pruning the optional `-darwin-arm64` package (the
`extraResources` copy is the guard); `hardenedRuntime` is ignored unsigned and
is kept for later.

---

## Verification (end to end)

1. `npm run test:run` and `npm run typecheck` exit 0. Test count recorded in
   STATUS; target ≥ 430 (388 minus 21 `agentSession` minus 4 `useAutopilot`
   minus 4 file-reading `runLog` tests, plus ≈ 60 new and ≈ 35 vendored).
2. From a cold start, the skill's quick reference brings the window up over
   `~/foreman-demo` and `cdp.mjs open-board` returns `ok: true, tickets: 2`.
3. Parity: a new ticket reaches Review unattended; a forced QA FAIL re-runs
   Engineer with the `attempt 1 of 3` prompt and the ticket recovers; the
   pipeline continues with the window closed.
4. Every live session's init line shows `auth=none` and `mcp=foreman` only.
5. `git grep -n nimbalyst-foreman -- app` returns nothing except the spike's
   header comment; `git grep -n "'../host'" -- app` returns nothing.
6. The packaged app runs BA.

## Out of scope, stays out

Worktrees (8b), ship (9), the face and plain-language pass (10), deleting
`extension/`, rewriting `CLAUDE.md`, moving `docs/superpowers/` — all S3 or
later. The `store/hash` value import in two components (constraint 5 debt) is
noted, not fixed. Model per role stays one value; tuning is a later decision.

## Self-review against the kickoff

- `app/main/` with store, session helpers, a runner of a few hundred lines, per-role MCP servers replacing allowlists — Tasks 2, 3, 4.
- `app/renderer/` with the moved board and styles; `foremanClient` over IPC; `agentSession` asks main to start a run; the feed reads the stream; `useAutopilot` moves to main — Tasks 1, 2, 5, 6.
- `app/preload.ts` typed and small — Task 2 (two methods).
- electron-vite and electron-builder lifted from Nimbalyst and trimmed — Tasks 1, 9.
- Parity on `~/foreman-demo`: create, reach Review, force a FAIL and loop — Task 6.
- S1's four findings honoured — Task 4 (`agent`, `strictMcpConfig`, model, `canUseTool`), Task 7 (`agent_type`).
