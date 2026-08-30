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
