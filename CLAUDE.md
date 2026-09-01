# Foreman

Desktop tool that drives Claude Code, on a Max subscription, through a gated
**BA → Engineer → QA** pipeline with a shared memory layer carrying context
between agent sessions.

**Who it is for (Rev 3, 2026-09-02):** a non-technical person building something
solid by describing what they want and watching it move through Planning,
Building and Checking. The default path from request to shipped code is
unattended. See spec amendments A11–A15 before adding any human step.

## What Foreman is, structurally

Foreman is a **private, closed-source Nimbalyst extension** (`com.foreman`).
It is not a fork. Nimbalyst is MIT; Foreman ships a `NOTICE` preserving that.

The extension owns its content area and its colors. It does not own the host
title bar, navigation gutter, or window frame — that ceiling is accepted and
designed around, not fought.

## Hard constraints — violating any of these breaks something real

1. **Never set `ANTHROPIC_API_KEY`.** Not in code, config, `.env`, test
   fixtures, or shell. It overrides the subscription and bills per token.
   Upstream strips it in `sdkOptionsBuilder.ts:373-375`; do not reintroduce it.
2. **The board panel declares `aiSupported: false`.** Setting it true makes the
   host force its own 400px `ChatSidebar` *inside* Foreman's region.
   `aiTools` is a separate top-level contribution and works without it.
3. **Every CSS selector is scoped under `.foreman-root`.** There is no shadow
   DOM, so reach-out CSS would work — and would break on upstream refactors and
   destroy the escalation path. Never style host chrome.
4. **Theme overrides use only the 20 supported keys.** Anything else is silently
   dropped: `bg, bg-secondary, bg-tertiary, bg-hover, bg-selected, bg-active,
   text, text-muted, text-faint, text-disabled, border, border-focus, primary,
   primary-hover, link, link-hover, success, warning, error, info`.
5. **Pipeline logic stays out of components.** Domain lives in `board/types.ts`,
   `board/stages.ts`, `board/transitions.ts` — pure, tested, no host imports.
   This is what ports unchanged if Foreman ever escalates to its own app.
6. **`NOT_VERIFIED` is a first-class `GateVerdict`.** A criterion with no
   runnable assertion is never a silent pass. Enforced in the type system.
7. **Registration is not a security boundary.** `callBackendTool` reaches only
   tools registered via `registerMcpTools`, so every tool must be registered and
   anything the panel can call an agent can call. The four tools in
   `WITHHELD_FROM_AGENTS` are withheld by the `tools:` allowlists in
   `extension/claude-plugin/agents/{ba,engineer,qa}.md` and by the `PreToolUse`
   guard beside them. **Both now exist and were verified live on 2026-09-01**: a session
   denied `set_design_gate` even when the tool was explicitly granted via
   `--allowedTools`. The backend module cannot distinguish a panel caller from
   an agent caller — `handleBackendTool` passes no caller identity — so there is
   no module-side check to add; do not propose one.
8. **Silence never advances a ticket.** Auto-advance past the design gate
   requires an explicit `completeness: complete` from BA. A missing field holds
   the ticket, because the failure being guarded against is BA not asking.
9. **Friction is a defect.** Every stop for a human, every selector, every
   confirmation is by exception and needs a written reason in the spec that
   adds it (A11). BA decides effort; the person never picks (A12). A strong
   recorded assumption beats a question.

## Repo layout

```
docs/spec/foreman-rev2.md          the spec + audit amendments (A1-A10)
docs/superpowers/specs/            design docs
docs/superpowers/plans/            implementation plans
extension/                         com.foreman itself, linked into Nimbalyst
  manifest.json                    panel + theme + backendModule contributions
  src/backend.ts                   the backend module: 8 MCP tools over the store
  src/host.d.ts                    the host contract Foreman declares it consumes
  src/store/                       frontmatter, schema, hash, gateDecision, ticketStore
  src/board/                       UI + the panel-side client
  src/styles/                      tokens.css, board.css — all scoped
STATUS.md                          current state, updated as work lands
```

## Dev loop

Nimbalyst needs **Node ≥24** (`nvm use 24`). Foreman's own tests run fine on 22.

```bash
# Foreman tests — standalone, no Nimbalyst needed
npm test

# Build the extension (from inside the Nimbalyst checkout)
cd ~/Documents/GitHub/nimbalyst/packages/extensions/foreman && npm run build

# Run the host
nvm use 24 && cd ~/Documents/GitHub/nimbalyst/packages/electron && npm run dev
```

Foreman is linked into `~/Documents/GitHub/nimbalyst/packages/extensions/foreman`
(a symlink; npm workspaces picks it up as `node_modules/@foreman/extension`).

Note: earlier notes claimed this puts Foreman in the built-in trust domain with
auto-granted backend modules. `isBuiltinExtensionPath` compares resolved real
paths, and ours resolves outside `packages/extensions/`, so that is probably
false. The module starts regardless. Treat the auto-grant claim as unverified.

## Design system

Grounded in the name: a foreman runs a crew and stamps work as it passes
inspection. Cards are **job tickets**; the two human gates render as
**thresholds between columns**, not chips inside them; the **gate stamp** is the
signature element.

Palette is job-ticket manila with **stamp-pad indigo `#3B3A8F`** as the accent —
deliberately not terracotta, which is the generic house style. Type is **Zilla
Slab** (display/body) and **IBM Plex Mono** (chips, ids, counts, stamps).
Typography is panel-scoped only; the host theme system carries colors but has no
font field.

## What Foreman reuses rather than builds

- `nimbalyst-memory` engine — hybrid retrieval, embedders, facts, MCP server,
  already tested. Foreman builds only the typed-handoff layer on top.
- `playwright` extension — test execution surface for the QA stage.
- The `planning` extension was the candidate for worktree spawning. It is not
  used: `sendPrompt` has no working-directory option, so the backend module
  manages worktrees itself (A13).

## Licensing

Everything Foreman depends on is MIT. The AGPL report circulating publicly
applies only to Nimbalyst's collaboration **sync server**, a separate project not
in the repo. Closed-source Foreman is fine with the `NOTICE` preserved. Bundled
fonts are OFL and recorded there too.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).

### Four graphs: pass --graph for anything outside Foreman

The default `graphify-out/graph.json` covers **Foreman only**. Nimbalyst is
indexed as three separate graphs under `~/.graphify/`, deliberately split
because one 35k-node monorepo graph would truncate every query:

| Graph | Covers | Size |
|---|---|---|
| *(default)* | Foreman | 420 nodes |
| `~/.graphify/nimbalyst-extension-sdk/graphify-out/graph.json` | host contracts | 606 nodes |
| `~/.graphify/nimbalyst-electron/graphify-out/graph.json` | panels, hooks, backend routing | 18,473 nodes |
| `~/.graphify/nimbalyst-runtime/graphify-out/graph.json` | providers, sessions, storage | 9,599 nodes |

```bash
SDK=~/.graphify/nimbalyst-extension-sdk/graphify-out/graph.json
graphify explain "PanelHost" --graph "$SDK"        # 9 methods; callBackendTool is NOT one
graphify god-nodes --top 8 --graph "$RT"           # architectural hubs
```

All three are AST-only (`--code-only`), so rebuilding is free and takes seconds:

```bash
graphify extract ~/Documents/GitHub/nimbalyst/packages/extension-sdk \
  --code-only --out ~/.graphify/nimbalyst-extension-sdk
```

They live under `~/.graphify/` rather than inside the Nimbalyst checkout, so
that clone stays clean for upstream merges.

**The graph locates declarations; it does not give signatures.** It will tell you
`ExtensionStorage.get()` is at `panel.ts:L631` but not that `get` is synchronous
— which is the bug that shipped. Use it to find the line, then read it. See the
`verifying-host-contracts` skill.

**Community names are unlabeled on the Nimbalyst graphs** (they show as
"Community 94"). Labeling needs LLM calls and `explain`/`path` do not use names,
so it was skipped. Run `graphify label <dir> --backend=claude-cli
--max-concurrency=1` if you ever want readable reports.

### Operational gotchas (learned by testing, 2026-08-31)

- **`query` truncates hard.** The default budget cut 43 of 68 nodes on a real
  question and never reached the file that answered it. Raise `--budget`, or
  narrow, or follow up with `explain`.
- **`explain "<name>"` is often ambiguous** when a name appears in both code and
  docs. It prints the candidate node ids — re-run with the full id, e.g.
  `graphify explain "extension_src_store_gatedecision_gatedecision"`.
- **`path` is directed by default** and frequently finds nothing. Add
  `--undirected` before concluding two things are unrelated.
- **`explain` is the most useful of the three** for code: it returns typed,
  provenance-tagged edges with line numbers (`<-- reconcileGate() [calls]
  [EXTRACTED] ticketStore.ts:L151`).
- **Semantic passes must use `--backend claude-cli`** — the only backend that
  reads no API key. Never a bare `graphify extract .`.
- `.graphifyignore` excludes `.claude/skills/graphify/` so graphify's own ~11k
  words of vendor docs stay out of the Foreman graph.
