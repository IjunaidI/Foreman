# Foreman

Desktop app that drives Claude Code, on a Max subscription, through a gated
**BA → Engineer → QA** pipeline. Its own Electron app since 2026-09-04; before
that it was an extension of the Nimbalyst editor, and `NOTICE` records what was
kept from that under MIT.

**Who it is for (Rev 3, 2026-09-02):** a non-technical person building something
solid by describing what they want and watching it move through Planning,
Building and Checking. The default path from request to shipped code is
unattended. See spec amendments A11–A16 before adding any human step.

## Hard constraints — violating any of these breaks something real

1. **Never set `ANTHROPIC_API_KEY`.** Not in code, config, `.env`, test
   fixtures, or shell. It overrides the subscription and bills per token.
   `app/main/session/env.ts` strips it (and `OPENAI_API_KEY`) from the process
   env, the login-shell env, and the settings env before every spawn, and the
   runner refuses to start if one survives. Do not weaken that.
2. **The spawn env is the contract with the Max login.** Every session gets
   `CLAUDE_CODE_ENTRYPOINT=cli` (anything else is classed third-party and
   throttled first), the login shell's `PATH` (a GUI app starts without git or
   npm), an explicitly resolved SDK binary (asar cannot find it), and the MCP
   idle watchdog off (our server is in-process). All of it lives in `env.ts`;
   change it there and nowhere else.
3. **The SDK is the only upstream, pinned exactly.** `@anthropic-ai/claude-agent-sdk`
   is pinned to one version in `package.json` and bumped deliberately, never by
   `^`. When it is bumped, diff `app/main/session/vendor/` against the helper
   folder in `~/Documents/GitHub/nimbalyst-latest` (the command is in the
   vendor `README.md`) because those files encode what the SDK does not say.
   The SDK gives you signatures but not behaviour: find the line, then read it,
   and when the runtime disagrees with the type, the runtime wins.
4. **Per-role MCP servers are the tool boundary.** A role's session is built
   from its row in `app/main/session/roles.ts`: an in-process MCP server that
   exposes only that role's store tools, `allowedTools` granting exactly those
   plus its natives, `strictMcpConfig: true` so the person's own MCP servers
   never mount, and `canUseTool` denying everything else so an unattended run
   never waits on a person. The tools in `WITHHELD_FROM_AGENTS` are not
   withheld by a check; they are never constructed into any role's server. The
   `PreToolUse` guard in `app/claude-plugin/hooks/guard-store.sh` is defense in
   depth behind that, not the boundary. The zod shapes in
   `app/main/session/server.ts` are the schema an agent reads, and zod drops
   any key they do not name: a field added to `tools.ts` alone never reaches
   the store (`server.test.ts` holds the two together).
5. **Pipeline logic stays out of components.** Domain lives in `app/shared/`
   (`types.ts`, `stages.ts`, `transitions.ts`, `autopilot.ts`, `ticketSchema.ts`)
   — pure, tested, no Electron imports. Main and the renderer both import it.
6. **`NOT_VERIFIED` is a first-class `GateVerdict`.** A criterion with no
   runnable assertion is never a silent pass. Enforced in the type system, and
   the store recomputes every verdict from the evidence, so QA cannot pass
   itself.
7. **Silence never advances a ticket.** Auto-advance past the design gate
   requires an explicit `completeness: complete` from BA. A missing field holds
   the ticket, because the failure being guarded against is BA not asking.
8. **Friction is a defect.** Every stop for a human, every selector, every
   confirmation is by exception and needs a written reason in the spec that
   adds it (A11). BA decides effort; the person never picks (A12). A strong
   recorded assumption beats a question.
9. **Main is the only writer of `.foreman/`.** Roles write through the store
   tools; the renderer writes through IPC; a person's Claude Code session in
   this repo is denied `Write`/`Edit` there by `.claude/hooks/`. The files are
   the audit trail.

## Repo layout

```
docs/spec/foreman-rev2.md          the spec + amendments (A1–A16)
docs/specs/                        design docs, one per plan
docs/plans/                        implementation plans, one per plan
docs/archive/host-contracts/       the extension era, kept for the reasoning
docs/2026-09-03-standalone-kickoff.md   why Foreman left the host; S1–S3
app/
  main/                            Electron main
    index.ts                       window, IPC wiring, the autopilot loop
    tools.ts                       the store's tool table (WITHHELD_FROM_AGENTS)
    store/                         frontmatter, schema, hash, gate/stage/verdict/
                                   effort decisions, ticketStore, runLog
    session/                       env, roles, the in-process MCP server, the
                                   runner, the feed; vendor/ is copied helpers
    runs.ts, autopilot.ts          run records and the chaining tick
  renderer/                        the board (React), styles
  shared/                          the pure domain both sides import
  preload.ts                       the typed IPC surface
  claude-plugin/                   agents/{ba,engineer,qa}.md, hooks/guard-store.sh
build/, electron-builder.yml       packaging (unsigned until Plan 9)
STATUS.md                          current state, updated as work lands
```

## Dev loop

Node ≥24 (`nvm use 24`; npm 10 on Node 22 cannot install this project).

```bash
npm run test:run                 # the suite; plain `npm test` watches
npm run typecheck
FOREMAN_PROJECT=~/foreman-demo env -u ELECTRON_RUN_AS_NODE npm run dev
npm run dist                     # unsigned DMG in dist/
```

The `env -u` is mandatory in VS Code terminals, and never start a second
instance while one is alive. Both traps, the CDP driver, where main's log is,
and how to seed tickets are in `.claude/skills/running-foreman/SKILL.md`.
`~/foreman-demo` is the project to exercise roles on; it is outside
`~/Documents` so macOS file permissions do not bite.

Plans are written docs in `docs/plans/`, in the shape of
`2026-09-02-foreman-autopilot.md`: numbered steps, each with the test first,
the exact command, and what its output must say. Work is done inline and
merged to `main` after each plan.

## Design system

Grounded in the name: a foreman runs a crew and stamps work as it passes
inspection. Cards are **job tickets**; the two human gates render as
**thresholds between columns**, not chips inside them; the **gate stamp** is the
signature element.

Palette is job-ticket manila with **stamp-pad indigo `#3B3A8F`** as the accent.
Type is **Zilla Slab** (display/body) and **IBM Plex Mono** (ids, counts,
stamps). Tokens live in `app/renderer/styles/tokens.css` and `theme.css`; every
selector is scoped under `.foreman-root`. Since Plan 10 the board is **the
wall**: slab headings in sentence case, plain-paper cards with one live line,
the two checks as manila bands, a ticket opened full-window as a work order.
**Every word a person reads comes from `app/renderer/board/words.ts`** (A14):
the planner, the builder, the checker; Requests · Planning · Building ·
Checking · Ready; the stamp is the one thing in capitals. `face.test.tsx`
greps the DOM for the old vocabulary, so a component that spells `BA` fails.

## Licensing

Everything Foreman depends on is MIT or OFL. The helper files under
`app/main/session/vendor/` were copied from Nimbalyst (MIT) and are listed in
`NOTICE`; Foreman maintains them from here. Bundled fonts are OFL and recorded
there too. Foreman itself is closed-source.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).

### Operational gotchas (learned by testing)

- **`query` truncates hard.** Raise `--budget`, or narrow, or follow up with
  `explain`.
- **`explain "<name>"` is often ambiguous** when a name appears in both code and
  docs. It prints the candidate node ids — re-run with the full id.
- **`path` is directed by default** and frequently finds nothing. Add
  `--undirected` before concluding two things are unrelated.
- **`explain` is the most useful of the three** for code: it returns typed,
  provenance-tagged edges with line numbers.
- **Semantic passes must use `--backend claude-cli`** — the only backend that
  reads no API key (constraint 1). Never a bare `graphify extract .`.
- `.graphifyignore` excludes `.claude/skills/graphify/` so graphify's own vendor
  docs stay out of the graph.
- Graphify also installs **git** hooks that rebuild the graph after every commit
  and checkout. A rebuild line in Bash output is not evidence that the Claude
  Code hooks in `.claude/settings.json` loaded.
