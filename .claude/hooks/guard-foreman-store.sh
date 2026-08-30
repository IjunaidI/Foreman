#!/usr/bin/env bash
# PreToolUse hook: .foreman/ is written through the store's tools, not by hand.
#
# Half of what makes the design gate real (spec: "Where the gate is actually
# enforced"). The other half is the role subagents' tool allowlists.
#
# KNOWN HOLE: this matches Edit and Write only. A Bash heredoc redirected into
# .foreman/ still gets through. Closing that properly needs the subagent
# allowlists in the roles plan; do not mistake this hook for full enforcement.
set -uo pipefail

path="$(cat 2>/dev/null | python3 -c "
import json, sys
try:
    d = json.load(sys.stdin)
except Exception:
    print(''); raise SystemExit
print(d.get('tool_input', {}).get('file_path', '') or '')
" 2>/dev/null)"

case "$path" in
  */.foreman/*|.foreman/*)
    python3 -c "
import json
print(json.dumps({
    'hookSpecificOutput': {
        'hookEventName': 'PreToolUse',
        'permissionDecision': 'deny',
        'permissionDecisionReason': (
            'Tickets are written through the Foreman store, never edited directly. '
            'Use the backend tools (create_ticket, write_requirements, answer_question, '
            'set_design_gate, recall_ticket) so the gate decision and derived stage stay '
            'correct. For test fixtures, write the file from Bash instead.'
        ),
    }
}))
"
    ;;
  *) exit 0 ;;
esac
