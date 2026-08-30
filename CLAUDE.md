# Foreman

Desktop tool that drives Claude Code, on a Max subscription, through a gated
**BA → Engineer → QA** pipeline with a shared memory layer carrying context
between agent sessions.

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
   `WITHHELD_FROM_AGENTS` are withheld by subagent allowlists and a `PreToolUse`
   hook — neither of which exists yet, so nothing enforces the gate today.
8. **Silence never advances a ticket.** Auto-advance past the design gate
   requires an explicit `completeness: complete` from BA. A missing field holds
   the ticket, because the failure being guarded against is BA not asking.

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
- `planning` extension — session spawning with worktree and model inheritance.

## Licensing

Everything Foreman depends on is MIT. The AGPL report circulating publicly
applies only to Nimbalyst's collaboration **sync server**, a separate project not
in the repo. Closed-source Foreman is fine with the `NOTICE` preserved. Bundled
fonts are OFL and recorded there too.
