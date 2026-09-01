---
name: running-foreman
description: Use when you need to see a Foreman change working in the real Electron app, screenshot the board, confirm the backend module started, or debug behaviour that passing tests do not reproduce.
---

# Running Foreman

## Overview

Foreman's tests run standalone, but the extension only proves itself inside
Nimbalyst. Two of this project's worst bugs passed every test and failed on
first open. **Green tests are not evidence the panel works.**

This skill is the launch loop and the four traps that waste an hour each.

## Quick reference

```bash
nvm use 24                                    # 24 everywhere. npm 10/Node 22 fails to install.

# 1. Build both bundles (panel + backend module)
cd ~/Documents/GitHub/nimbalyst/packages/extensions/foreman && npm run build

# 2. Make sure nothing is already running
pkill -f "electron-vite dev"
until ! pgrep -f "nimbalyst/node_modules/electron" >/dev/null; do sleep 1; done

# 3. Launch — the env -u is mandatory, see traps
cd ~/Documents/GitHub/nimbalyst/packages/electron
nohup env -u ELECTRON_RUN_AS_NODE npx electron-vite dev > /tmp/foreman-dev.log 2>&1 &

# 4. Wait for the debugger, then drive it
until curl -s --max-time 2 http://127.0.0.1:9222/json/list | grep -q Nimbalyst; do sleep 3; done
node .claude/skills/running-foreman/cdp.mjs open-board /tmp/board.png
```

Then **read the screenshot**. Do not infer the UI from the DOM query alone.

## The four traps

**`ELECTRON_RUN_AS_NODE=1` is set in VS Code terminals.** It makes the Electron
binary run as plain Node, so the app dies at startup on `electron.app` being
undefined, and `npx electron --version` reports the *Node* version. Always
launch with `env -u ELECTRON_RUN_AS_NODE`.

**Never start a new instance while the old one is shutting down.** The
single-instance lock makes the new process exit immediately, leaving a window
whose renderer is empty and a log ending in `app.exit(0)`. It looks exactly like
the extension failed to load. Wait for the process to disappear first.

**Manifest changes need a full restart**, not a reload. Panel and CSS changes
only need `npm run build` plus a page reload.

**The app hydrates slowly.** Clicking the gutter button before React mounts gets
you a skeleton screenshot. Wait for the element, not a fixed delay — `cdp.mjs
open-board` already does.

## Reading the result

The board tells you where the failure is:

| What you see | Means |
|---|---|
| No Foreman button in the gutter | Extension did not load. Check the manifest is valid JSON and `dist/index.js` exists. |
| "Panel Error" with a stack | The panel component threw. Usually a host contract mismatch — see `verifying-host-contracts`. |
| Red banner, "Backend tool not available to this extension" | The backend module is not running. Check `enablement.default` is `"disabled"` and `dist/backend.js` exists. |
| Board renders, columns empty | No `.foreman/` in the open project, or every ticket is malformed. |
| A chat sidebar appears inside the panel | `aiSupported` is not `false`. |

## Seeding tickets

The board reads the project Nimbalyst has open, not the Foreman repo.

```bash
cd <the open project>
mkdir -p .foreman/FM-001
printf -- '---\nid: FM-001\ntitle: Test ticket\nstage: ba\ncreated: 2026-08-31T09:00:00.000Z\nupdated: 2026-08-31T09:00:00.000Z\ngates: {}\nretry:\n  attempt: 0\n  limit: 3\n---\n\nA summary.\n' > .foreman/FM-001/ticket.md
```

**Delete these afterwards.** They land in someone's real repository.

## Common mistakes

- Screenshotting without waiting, then concluding the extension is broken.
- Trusting a DOM query over the picture. `data-gate-by="auto"` being present says
  nothing about whether the stamp is legible.
- Leaving `.foreman/` fixtures behind in a project that is not Foreman.
- Rebuilding the panel but not the backend after touching `src/backend.ts` —
  `npm run build` does both; `vite build` alone does not.

## Headless: the roles without Electron

When the Nimbalyst checkout is TCC-restricted from your shell (`ls
packages/electron` says `Operation not permitted`) you cannot launch the host,
but you can still run BA, Engineer and QA against the **real store, rubric and
guard**. `headless.mjs` serves `extension/dist/backend.js` over stdio MCP under
the same server and tool names the host uses. First proven 2026-09-02 for
Plan 7's live verification; three roles ran a ticket Intake → Review in about
ninety seconds of agent time.

```bash
SKILL=~/Documents/GitHub/Foreman/.claude/skills/running-foreman
WS=/path/to/a/sample/project            # outside ~/Documents if TCC is biting
cd ~/Documents/GitHub/nimbalyst/packages/extensions/foreman && npm run build   # dist/backend.js
node $SKILL/headless.mjs $WS seed "Update the README intro" "Say what this is in one sentence."

cat > /tmp/foreman-mcp.json <<JSON
{ "mcpServers": { "nimbalyst-foreman": { "command": "node", "args": ["$SKILL/headless.mjs", "$WS"] } } }
JSON

cd $WS && env -u CLAUDECODE -u ANTHROPIC_MODEL command claude -p \
  "Use the foreman:ba subagent to write requirements for Foreman ticket FM-001." \
  --model sonnet \
  --plugin-dir ~/Documents/GitHub/Foreman/extension/claude-plugin \
  --mcp-config /tmp/foreman-mcp.json --strict-mcp-config \
  --allowedTools "Task,Read,Grep,Glob,mcp__nimbalyst-foreman__foreman_list_tickets,mcp__nimbalyst-foreman__foreman_get_ticket,mcp__nimbalyst-foreman__foreman_write_requirements,mcp__nimbalyst-foreman__foreman_ask_question" \
  --output-format json
```

For Engineer add `Edit,Write,Bash` and `foreman_write_impl_notes`; for QA add
`Write,Bash` and `foreman_write_test_report`. The allowlist grants; the agent's
own `tools:` still narrows (see the BA memory note — an ungranted tool makes
the role write nothing, which looks exactly like a held gate).

Three traps, all hit on the first attempt:

- **`claude` is a shell function** wrapping `claude-auto-retry`, which dies with
  `open terminal failed` in a non-interactive shell. Use `command claude`.
- **Pass `--model`.** A nested run inherits this session's default model, and an
  older CLI refuses it with `does not support this model` and exits in three
  seconds with a clean-looking JSON result. `--model sonnet` is fine for
  rubric checks.
- **The `--output-format json` result is the main session's, not the
  subagent's.** Read the ticket files for what actually happened, and the
  transcript under `~/.claude/projects/<escaped workspace>/` for which tools ran.

What it cannot tell you: anything about the panel. The chip, the stamp, the
modal are unit-tested and otherwise need the app.
