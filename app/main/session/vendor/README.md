# Vendored from Nimbalyst (MIT)

Copied **verbatim** from `packages/runtime/src/ai/server/providers/claudeCode/`
at upstream commit `f9f0232` (2026-09-03). Owned by Foreman from then on;
listed in `NOTICE`. The `NIMBALYST_CC_*` env names inside are kept so the diff
against upstream stays empty — Foreman's runner passes explicit numbers.

To check drift when the SDK is bumped:
`diff -r ~/Documents/GitHub/nimbalyst-latest/packages/runtime/src/ai/server/providers/claudeCode app/main/session/vendor | grep -v 'Only in'`
