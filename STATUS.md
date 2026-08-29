# Foreman — Status

**Updated:** 2026-08-29
**Branch:** `feat/foreman-shell-and-brand`
**Phase:** Plan 1 of 5 — shell and brand layer

## Where the project stands

Architecture is settled and audited. Foreman is a private Nimbalyst extension,
not a fork. The decision rests on a real audit of nimbalyst/nimbalyst @ v0.33.1,
recorded as amendments A1–A9 in `docs/spec/foreman-rev2.md`.

Nothing is built yet. Plan 1 is written and execution is starting.

## Plans

| # | Plan | State |
|---|---|---|
| 1 | Shell and brand layer | in progress |
| 2 | Memory and typed handoffs | not started |
| 3 | The three roles (BA / Engineer / QA) | not started |
| 4 | Gates and stage advancement | not started |
| 5 | The QA loop | not started |

Plan 1: `docs/superpowers/plans/2026-08-29-foreman-shell-and-brand.md`

## Plan 1 tasks

- [ ] **Task 1** — Repo scaffold and a loading extension
- [ ] **Task 2** — The Foreman theme
- [ ] **Task 3** — The board domain model
- [ ] **Task 4** — The board shell: columns and gate thresholds
- [ ] **Task 5** — The job ticket and the gate stamp
- [ ] **Task 6** — Identity polish: fonts, persistence, masthead

## Decisions locked

- **Base:** private Nimbalyst extension `com.foreman`, closed-source, MIT notice preserved.
- **Engine:** Claude Code on the Max subscription. `ANTHROPIC_API_KEY` never set. Codex secondary so QA is cross-harness.
- **Memory:** reuse the `nimbalyst-memory` engine as-is; Foreman builds only typed handoffs.
- **Roles:** native Claude Code subagents + hooks + skills before any bespoke orchestration.
- **Identity:** job-ticket manila, stamp-pad indigo accent, Zilla Slab + IBM Plex Mono, gate stamp as the signature.

## Known constraints

- **Node ≥24 required for Nimbalyst** (`nvm use 24`). v24.9.0 is installed. Foreman's own tests run on v22.
- **The panel never owns host chrome** — title bar, gutter, project rail, window frame stay Nimbalyst's. Foreman states its own name via an in-canvas masthead instead.
- **Serif cannot reach the host chrome.** The theme system carries colors only; typography is panel-scoped. Accepted as a deliberate chrome-vs-canvas split.

## Open questions

- Whether the extension links cleanly as an npm workspace symlink, or needs an rsync sync loop instead. Task 1 Step 8 decides it; record the answer here.
- Whether escalation to a standalone app on the vendored runtime is ever needed. Deferred until the chrome ceiling actually binds.

## Notes

- `README.md` carries an uncommitted edit that predates this work ("A new beginning" vs HEAD's "A one-stop solution for all problems"). Left alone deliberately.
