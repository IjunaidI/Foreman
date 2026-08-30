#!/usr/bin/env bash
# SessionStart hook: ANTHROPIC_API_KEY must never be set.
#
# Setting it overrides the Max subscription and bills per token. This is
# Foreman's first hard constraint, and it is invisible until the invoice.
set -uo pipefail

if [ -n "${ANTHROPIC_API_KEY:-}" ]; then
  python3 -c "
import json
print(json.dumps({
    'systemMessage': (
        'WARNING: ANTHROPIC_API_KEY is set in this environment. It overrides the '
        'Max subscription and bills per token. Unset it before running Foreman sessions.'
    ),
    'hookSpecificOutput': {
        'hookEventName': 'SessionStart',
        'additionalContext': (
            'ANTHROPIC_API_KEY is SET in this environment, violating Foreman constraint 1. '
            'Tell the user immediately and do not run agent sessions until it is unset.'
        ),
    }
}))
"
fi
exit 0
