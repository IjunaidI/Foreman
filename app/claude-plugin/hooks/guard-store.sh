#!/usr/bin/env bash
# PreToolUse guard shipped inside Foreman's Claude Code plugin. The rules live
# in guard-store.py beside this file; this wrapper exists because hooks.json
# names it and because python3, not bash, is what parses a payload reliably.
# One process per decision: this runs on every tool call of every role.
set -uo pipefail
exec python3 "$(dirname "$0")/guard-store.py"
