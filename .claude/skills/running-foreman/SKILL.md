---
name: running-foreman
description: Use when you need to see a Foreman change working in the real Electron app, screenshot the board, watch a role run, or debug behaviour that passing tests do not reproduce.
---

# Running Foreman

## Overview

Foreman is its own Electron app since S2 (2026-09-04). Its tests run
standalone, but the app only proves itself running. Two of this project's worst
bugs passed every test and failed on first open, and S2 found two more only by
watching live runs. **Green tests are not evidence the board works.**

This skill is the launch loop and the traps that waste an hour each.

## Quick reference

```bash
nvm use 24                                    # 24 for tooling; Electron ships its own Node
cd ~/Documents/GitHub/Foreman

# 1. Make sure nothing is already running (single-instance lock, see traps)
pkill -f "electron-vite dev"; pkill -f "Electron.app/Contents/MacOS/Electron"
until ! pgrep -f "MacOS/Electron" >/dev/null; do sleep 1; done

# 2. Launch on the demo project — the env -u is mandatory, see traps
FOREMAN_PROJECT=~/foreman-demo nohup env -u ELECTRON_RUN_AS_NODE npx electron-vite dev > /tmp/foreman-dev.log 2>&1 &

# 3. Wait for the debugger, then drive it
until curl -s --max-time 2 http://127.0.0.1:9222/json/list | grep -q '"title": "Foreman"'; do sleep 2; done
node .claude/skills/running-foreman/cdp.mjs open-board /tmp/board.png
```

Then **read the screenshot**. Do not infer the UI from the DOM query alone.

`cdp.mjs` takes `open-board [png]`, `eval <file.js> [png]`, `shot <png>`,
`reload`. `eval` runs a JS file in the page and prints its result; the S2
session's scripts (create a ticket through the intake dialog, press Run BA,
close the window) are the shape to copy.

## Where the evidence is

- **Main's log**: `~/Library/Application Support/foreman/foreman.log`, also
  echoed to the console. One line per run start, init (`model`, `auth`,
  `mcp`, `plugins`), denial, and outcome. **Read this file, not
  `/tmp/foreman-dev.log`**: electron-vite's pipe dropped main's lines after
  startup once in S2 and the file did not.
- **The store**: `<project>/.foreman/<id>/`. The ticket's `stage`, `gates`,
  `run` (in flight) and `runs` (history) are the truth about the pipeline.
- `FOREMAN_DIAG_HOOKS=1` adds a PreToolUse hook that logs `tool` and
  `agent_type` for a run's first three calls.

## The traps

**`ELECTRON_RUN_AS_NODE=1` is set in VS Code terminals.** It makes the Electron
binary run as plain Node, so the app dies at startup on `electron.app` being
undefined. Always launch with `env -u ELECTRON_RUN_AS_NODE`.

**Never start a new instance while the old one is alive.** The single-instance
lock makes the new process quit at once, and the old one keeps running with
the old code. Kill and wait for the process to disappear first. `open -a
Electron` does not start a second app; it fires `activate` on the running one,
which is how to get a window back after closing it.

**Killing the app mid-run leaves `run:` on the ticket.** The next start reaps
it (`runs.reapOrphans`), but an instance you did not kill will not, and the
autopilot refuses to double-start a ticket that looks in flight. If a ticket
you reset by hand never restarts, look for `run:` in its `ticket.md`.

**A role that ended with no evidence is "stalled" and will not restart** until
the ticket's `updated` is newer than that run's `ended_at`. Deleting a report
to re-run QA needs `updated` touched too.

**The shell's `grep` is ugrep.** `\[` patterns silently match nothing; use
`grep -F` for fixed strings.

**The first launch on a machine opens a folder dialog** and CDP cannot answer
it. Always pass `FOREMAN_PROJECT` (or `--project`) when driving the app.

## Seeding tickets

The board reads the project the app was pointed at, not the Foreman repo.
Tickets are written from Bash (the repo hook denies Write/Edit to `.foreman/`):

```bash
cd ~/foreman-demo
mkdir -p .foreman/FM-001
printf -- '---\nid: FM-001\ntitle: Test ticket\nstage: ba\ncreated: 2026-08-31T09:00:00.000Z\nupdated: 2026-08-31T09:00:00.000Z\ngates: {}\nretry:\n  attempt: 0\n  limit: 3\n---\n\nA summary.\n' > .foreman/FM-001/ticket.md
```

To start the demo clean: `cd ~/foreman-demo && git checkout . && rm -rf .foreman`.
**Delete fixtures afterwards** if the project is not the demo.

## Common mistakes

- Screenshotting without waiting, then concluding the app is broken.
- Trusting a DOM query over the picture.
- Reading `/tmp/foreman-dev.log` for run lines instead of the file log.
- Resetting a ticket by hand while an instance is running: it ticks within
  15 s and may grab the run before you relaunch.

## Headless: gone

The extension-era `headless.mjs` (stdio MCP over the built backend module)
served the Nimbalyst host's tool names and is deleted in S3. The app is the
way to run a role now; `app/spike/run-ba.ts` is the S1 record of running one
from a script, kept until S3 and not maintained.
