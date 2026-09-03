#!/usr/bin/env bash
# PreToolUse guard shipped inside Foreman's Claude Code plugin.
#
# This is defence in depth, not the primary boundary. The primary boundary is
# the `tools:` allowlist in agents/ba.md — an agent cannot call a tool it was
# never granted. This exists because that allowlist binds only the subagent: a
# main session that did the analysis itself would still hold every tool, and
# could otherwise stamp its own gate or rewrite ticket.md by hand.
set -uo pipefail

payload="$(cat 2>/dev/null)"

deny() {
  python3 -c "
import json, sys
print(json.dumps({
    'hookSpecificOutput': {
        'hookEventName': 'PreToolUse',
        'permissionDecision': 'deny',
        'permissionDecisionReason': sys.argv[1],
    }
}))
" "$1"
  exit 0
}

# Reads one field out of the payload. `tool_name` and `agent_type` are
# top-level; everything else is looked up inside `tool_input`.
field() {
  printf '%s' "$payload" | python3 -c "
import json, sys
try:
    d = json.load(sys.stdin)
except Exception:
    print(''); raise SystemExit
key = sys.argv[1]
if key in ('tool_name', 'agent_type'):
    print(d.get(key, '') or '')
else:
    print(d.get('tool_input', {}).get(key, '') or '')
" "$1" 2>/dev/null
}

# The first write target in a shell command that does not look like a test
# path, or nothing if there is none.
#
# Targets are extracted rather than substring-matched, so `2>&1` and
# `>/dev/null` behave and `| tee foo.test.ts` is allowed. In-place editors are
# refused outright: QA has no legitimate reason to sed a file in place, and
# recovering their target reliably is not something a hook should attempt.
qa_bash_offender() {
  printf '%s' "$1" | python3 -c "
import re, sys

cmd = sys.stdin.read()
TEST = re.compile(r'(\.test\.|\.spec\.|_test\.|test_|/tests?/|__tests__/|/spec/)')

if re.search(r'\b(sed|perl|ruby)\b[^;|&]*\s-i\b', cmd) or re.search(r'\bdd\b[^;|&]*\bof=', cmd):
    print('an in-place edit'); raise SystemExit

targets = re.findall(r'>>?\s*(?!&)([^\s;|&<>]+)', cmd)
targets += re.findall(r'\btee\b\s+(?:-a\s+)?([^\s;|&<>]+)', cmd)

for t in targets:
    if t == '/dev/null':
        continue
    if not TEST.search(t):
        print(t)
        break
"
}

tool="$(field tool_name)"

# The four human-only decisions. Matched by suffix because the host wraps tool
# names in an MCP server prefix — see
# docs/archive/host-contracts/2026-09-01-ba-session-tools.md.
case "$tool" in
  *answer_question|*set_design_gate|*recall_ticket|*advance_stage|*prepare_run|*finish_run)
    deny "This is a human decision, not an agent's. Answering a question, setting the design gate, recalling a ticket, and advancing a stage are reserved for the person running Foreman. Marking a run as started or finished is the board's bookkeeping, not an agent's."
    ;;
esac

case "$tool" in
  Edit|Write|NotebookEdit)
    target="$(field file_path)"
    case "$target" in
      */.foreman/*|.foreman/*)
        deny "Tickets are written through the Foreman store tools, never by editing .foreman/ directly. Use write_requirements or ask_question so the gate decision and derived stage stay correct."
        ;;
    esac
    ;;
esac

# Engineer and QA both hold Bash, which routes around the file-path rule above:
# a heredoc into .foreman/ is a write by any other name. Matched on the whole
# command rather than on a parsed path, because parsing a shell string reliably
# is not something a hook should attempt. Agents have store tools for reading a
# ticket, so denying every mention costs them nothing.
case "$tool" in
  Bash)
    cmd="$(field command)"
    case "$cmd" in
      *.foreman/*|*.foreman\ *|*/.foreman*)
        deny "Tickets are read and written through the Foreman store tools, never through the shell. Use get_ticket, write_impl_notes, or write_test_report."
        ;;
    esac
    ;;
esac

# QA writes tests; it does not write the code those tests judge. Keyed on
# agent_type, which the CLI sets to the namespaced agent name for a subagent
# call, or on FOREMAN_ROLE, which Foreman's runner puts in the spawn env now
# that the role is the session's main thread and there may be no agent_type
# at all. Hook commands are children of the CLI and inherit that env.
#
# The path patterns are a convention, not a proof: a project that keeps tests
# somewhere unusual will see a legitimate write denied. That is the safe
# direction to be wrong — the deny is loud, and QA marks the criterion
# not_verified rather than silently patching the source.
if [ "$(field agent_type)" = "foreman:qa" ] || [ "${FOREMAN_ROLE:-}" = "qa" ]; then
  case "$tool" in
    Write|Edit|NotebookEdit)
      target="$(field file_path)"
      case "$target" in
        *.test.*|*.spec.*|*_test.*|*test_*|*/test/*|*/tests/*|*/__tests__/*|*/spec/*)
          ;;
        *)
          deny "QA writes tests, not the code under test. This path does not look like a test file. If a criterion cannot be checked without changing source, that is a failed or not_verified result — report it, do not fix it."
          ;;
      esac
      ;;
    Bash)
      # QA also holds Bash, and a redirection would walk straight around the
      # rule above — the same way a heredoc walked around the .foreman/ rule.
      # QA's shell is for running tests, not for writing files.
      offender="$(qa_bash_offender "$(field command)")"
      if [ -n "$offender" ]; then
        deny "QA runs tests through the shell but does not write through it — this command writes to $offender. Create test files with Write, which is already scoped to test paths. If a criterion cannot be checked without changing source, that is a failed or not_verified result."
      fi
      ;;
  esac
fi

exit 0
