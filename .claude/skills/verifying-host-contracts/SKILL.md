---
name: verifying-host-contracts
description: Use when about to call, mock, type, or declare any Nimbalyst host API — PanelHost, ExtensionStorage, callBackendTool, ExtensionServices, manifest contribution fields, backend module services, or theme keys.
---

# Verifying Host Contracts

## Overview

Foreman consumes Nimbalyst's extension API through `extension/src/host.d.ts`, a
hand-written mirror. Nothing checks that mirror against reality — not the
compiler, not the tests. **A wrong signature there passes every test and fails
only in the running app.**

Core principle: **read the real signature; never infer it.** The source of truth
is always `~/Documents/GitHub/nimbalyst/packages/extension-sdk/src/types/`.

## The Iron Law

**Before writing a line that touches a host API, open the SDK type and read it.**

Not the docs. Not a similar extension's usage. Not what the name implies. The
type declaration.

### Use the SDK graph to find it fast, then read the source

Nimbalyst is indexed as three separate graphs, AST-only and free to rebuild:

```bash
SDK=~/.graphify/nimbalyst-extension-sdk/graphify-out/graph.json   # host contracts
EL=~/.graphify/nimbalyst-electron/graphify-out/graph.json         # how the host wires panels/hooks/backends
RT=~/.graphify/nimbalyst-runtime/graphify-out/graph.json          # providers, sessions, storage

graphify explain "PanelHost" --graph "$SDK"
graphify explain "ExtensionStorage" --graph "$SDK"
```

`explain` returns the member list with exact `file:line` for each — it answers
"is this method on this interface?" in one command. Asking it about `PanelHost`
lists nine methods and **`callBackendTool` is not among them**, which is the
whole detour that cost an afternoon.

**But the graph gives you members and line numbers, not signatures.** It tells
you `.get()` is at `panel.ts:L631`; it does not tell you `get` is synchronous.
That is the bug that shipped. So the rule is unchanged:

**Use the graph to locate the declaration, then open the file and read it.**

The default project graph (`graphify-out/graph.json`, no `--graph` flag) covers
Foreman only. Querying *that* one about a host API returns
`extension/src/host.d.ts` — the hand-written mirror that has been wrong twice.
Always pass `--graph "$SDK"` for host contracts.

```bash
NB=~/Documents/GitHub/nimbalyst
sed -n "/^export interface PanelHost {/,/^}/p" "$NB/packages/extension-sdk/src/types/panel.ts"
grep -rn -A20 "export interface ExtensionStorage" "$NB/packages/extension-sdk/src/types/"
grep -rn -A15 "export type ExtensionPermissionId" "$NB/packages/extension-sdk/src/types/"
```

## What this has already cost

Every row is a real failure from building Foreman, not a hypothetical.

| Inferred | Actual | Cost |
|---|---|---|
| `storage.get` returns a Promise | Returns `T \| undefined` **synchronously** | Panel crashed on open with "Cannot read properties of undefined (reading 'then')". Tests passed — they mocked the same wrong shape. |
| `callBackendTool` is on `PanelHost` | Only on `SettingsPanelProps` and `ExtensionServices.ai` | Would have broken the entire panel↔backend design. Caught one step before writing a plan around it. |
| Unregistered methods are panel-callable | `callBackendTool` resolves only against `registerMcpTools` output | Invalidated the security model in an approved design. Required a spec correction. |
| `enablement.default: "enabled"` | `'disabled'` is the only supported value | Backend module silently never started. Surfaced only as "Backend tool not available to this extension". |

## Red flags — stop and read the type

- "It probably returns a promise" — most host reads are synchronous.
- "The memory extension does it this way" — it may reach APIs a panel cannot.
  Its host-only methods are called by **main**, a path panels do not have.
- "The field name implies what it accepts" — `enablement.default` accepts
  exactly one value despite reading like a boolean choice.
- "My test passes" — if you wrote the mock from the same assumption, the test
  proves only that you are consistent with yourself.
- "I'll check if it breaks" — it breaks in the running app, not in CI, and the
  symptom rarely names the cause.

## Mocks are not evidence

When you mock a host API in a test, the mock's shape is an assertion about
reality. Copy it from the SDK type, then say so:

```ts
/**
 * Mirrors the real host contract: storage.get is SYNCHRONOUS, storage.set is
 * async. An earlier version mocked get as a promise, which hid a crash.
 */
storage: { get: () => stored, set }
```

If a mock and `host.d.ts` disagree, both are suspect. Re-read the SDK.

## After verifying

When you add a member to `host.d.ts`, paste the real signature and note anything
surprising in a comment. The next reader should not have to re-derive it.

Then confirm it end to end — a signature can be right while the wiring is wrong.
**REQUIRED SUB-SKILL:** Use `running-foreman` to see it work in the app.
