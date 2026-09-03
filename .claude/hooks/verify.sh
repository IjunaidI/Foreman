#!/usr/bin/env bash
# Stop hook: refuse to end a turn with failing tests or a broken typecheck.
#
# Exists because this session once reported "typecheck clean" by reading the
# exit code of `tail` rather than `tsc`. A hook cannot make that mistake.
#
# Only runs when something under app/ (or the dying extension/) actually
# changed, so ordinary conversation turns are not slowed down.
set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
cd "$REPO" || exit 0

payload="$(cat 2>/dev/null || echo '{}')"

# Never loop: if we already blocked once this turn, let the stop through.
if printf '%s' "$payload" | grep -q '"stop_hook_active"[[:space:]]*:[[:space:]]*true'; then
  exit 0
fi

# Nothing to check unless app source moved.
if [ -z "$(git status --porcelain -- app extension 2>/dev/null)" ]; then
  exit 0
fi

# Node 24: npm 10 on Node 22 cannot even install this project.
NODE24="$(ls -d "$HOME"/.nvm/versions/node/v24* 2>/dev/null | sort -V | tail -1)"
[ -n "$NODE24" ] && export PATH="$NODE24/bin:$PATH"

fail=""
if ! test_out="$(npx vitest --run 2>&1)"; then
  fail="Tests failed:\n$(printf '%s' "$test_out" | tail -25)"
elif ! type_out="$(npx tsc --noEmit 2>&1)"; then
  fail="Typecheck failed:\n$(printf '%s' "$type_out" | tail -25)"
fi

if [ -n "$fail" ]; then
  python3 - "$fail" <<'PY'
import json, sys
reason = sys.argv[1].replace('\\n', '\n')
print(json.dumps({
    "decision": "block",
    "reason": f"app/ changed but verification failed. Fix before finishing.\n\n{reason}",
}))
PY
  exit 0
fi
exit 0
