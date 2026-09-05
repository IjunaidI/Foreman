#!/usr/bin/env python3
"""PreToolUse guard shipped inside Foreman's Claude Code plugin.

This is defence in depth, not the primary boundary. The primary boundary is
construction: a role's session is built from its own tool list, so a tool it
was never given does not exist for it. This exists because a person's own
session that loads the plugin still holds every tool, and could otherwise
stamp its own gate or rewrite ticket.md by hand.

Reads the payload on stdin as the CLI pipes it, and FOREMAN_ROLE and
FOREMAN_WORKTREE from the env as Foreman's runner spawns it (hook commands are
children of the CLI and inherit that env). Empty stdout is an allow; a deny is
JSON naming the reason. One process per decision, because this runs on every
tool call of every role.

Rules, in the order they run; the first deny wins:
  1. the withheld store tools, by suffix
  2. the store directory, by path (Write/Edit) and by mention (Bash)
  3. the ticket's worktree, when FOREMAN_WORKTREE is set (Plan 8b)
  4. QA writes only test files
"""
import json
import os
import re
import sys


def deny(reason):
    print(json.dumps({
        'hookSpecificOutput': {
            'hookEventName': 'PreToolUse',
            'permissionDecision': 'deny',
            'permissionDecisionReason': reason,
        }
    }))
    sys.exit(0)


try:
    payload = json.load(sys.stdin)
except Exception:
    sys.exit(0)

tool = payload.get('tool_name') or ''
agent_type = payload.get('agent_type') or ''
cwd = payload.get('cwd') or ''
tool_input = payload.get('tool_input') or {}
file_path = tool_input.get('file_path') or ''
command = tool_input.get('command') or ''
role = os.environ.get('FOREMAN_ROLE', '')
worktree = os.environ.get('FOREMAN_WORKTREE', '')

WRITE_TOOLS = ('Edit', 'Write', 'NotebookEdit')

# 1. The human-only decisions. Matched by suffix because the CLI wraps tool
# names in an MCP server prefix (mcp__foreman__<tool>).
WITHHELD = ('answer_question', 'set_design_gate', 'recall_ticket', 'send_message', 'advance_stage', 'prepare_run', 'finish_run')
if tool.endswith(WITHHELD):
    deny("This is a human decision, not an agent's. Answering a question, setting the design gate, "
         "recalling a ticket, writing on the chat, and advancing a stage are reserved for the person running Foreman. "
         "Marking a run as started or finished is the board's bookkeeping, not an agent's.")

# 2. The store directory. By path for the file tools; by mention for Bash,
# because a heredoc into .foreman/ is a write by any other name and parsing a
# shell string reliably is not something a hook should attempt. Agents have
# store tools for reading a ticket, so denying every mention costs them
# nothing. `.foreman` not followed by a word character or a hyphen, so
# `.foreman/`, a bare `.foreman` and a quoted one match while
# `.foreman-worktrees/` (Plan 8b) does not.
def mentions_store(text):
    return re.search(r'\.foreman(?![\w-])', text) is not None


if tool in WRITE_TOOLS and ('/.foreman/' in file_path or file_path.startswith('.foreman/')):
    deny("Tickets are written through the Foreman store tools, never by editing .foreman/ directly. "
         "Use write_requirements or ask_question so the gate decision and derived stage stay correct.")
if tool == 'Bash' and mentions_store(command):
    deny("Tickets are read and written through the Foreman store tools, never through the shell. "
         "Use get_ticket, write_impl_notes, or write_test_report.")


# The write targets of a shell command: redirections and tee, extracted rather
# than substring-matched so `2>&1` and `>/dev/null` behave.
def shell_targets(cmd):
    targets = re.findall(r'>>?\s*(?!&)([^\s;|&<>]+)', cmd)
    targets += re.findall(r'\btee\b\s+(?:-a\s+)?([^\s;|&<>]+)', cmd)
    return [t.strip('\'"') for t in targets]


def in_place_edit(cmd):
    return (re.search(r'\b(sed|perl|ruby)\b[^;|&]*\s-i\b', cmd) is not None
            or re.search(r'\bdd\b[^;|&]*\bof=', cmd) is not None)


# 3. Engineer and QA work in the ticket's worktree (Plan 8b, spec A13).
# Foreman's runner makes it the session's cwd and puts its path in
# FOREMAN_WORKTREE. A write that resolves outside it is denied, by tool and
# through the shell. Reads are not: an agent that reads the project copy
# builds against stale code, and QA catches that. Unset means the store gave
# no worktree — a project that is not a git repository, or a person's own
# session — and the rule is off. Real paths on both sides, so a symlinked
# tmpdir or project compares equal.
def resolve(target, base):
    p = os.path.expanduser(target)
    if not os.path.isabs(p):
        p = os.path.join(base, p)
    return os.path.realpath(p)


def worktree_bash_offender(cmd, base, wt):
    """The first shell write target outside the worktree, or None.

    The session's cwd is the worktree, so a relative target is inside unless
    the command starts with a cd elsewhere; a leading cd is honoured, absolute
    or relative. In-place editors are allowed only when the effective
    directory is inside the worktree — their file argument is not recovered.
    """
    w = os.path.realpath(wt)

    def inside(p):
        return p == w or p.startswith(w + os.sep)

    m = re.match(r'\s*cd\s+(?:"([^"]+)"|\'([^\']+)\'|(\S+))\s*(?:&&|;)', cmd)
    eff = resolve(m.group(1) or m.group(2) or m.group(3), base) if m else os.path.realpath(base)
    if in_place_edit(cmd) and not inside(eff):
        return 'an in-place edit outside the worktree'
    for t in shell_targets(cmd):
        if t.startswith('/dev/'):
            continue
        if not inside(resolve(t, eff)):
            return t
    return None


# A git subcommand that moves refs or the working tree, or None. Agents never
# run git (spec A13): the store commits their work when they write their
# notes, and a checkout, reset or stash in the worktree would lose it.
# Reading git — status, diff, log, show, blame — is fine.
GIT_MOVES = (r'(commit|checkout|switch|reset|stash|rebase|merge|push|pull|fetch|clean|cherry-pick|'
             r'revert|am|tag|worktree|restore|rm|mv|init|clone)')
# Options before the subcommand, with or without an argument: -C <dir>, -c k=v, --no-pager.
GIT_CALL = r'(?:^|[;&|(]\s*|\s)git\b(?:\s+-[A-Za-z]\S*(?:\s+[^-\s]\S*)?|\s+--\S+)*\s+'


def git_offender(cmd):
    # Quoted strings first: an Engineer once ran
    #   git -c user.name="Mohammad Junaid" commit -q -F - <<'EOF'
    # and the space inside the quotes ended the option matcher before it
    # reached `commit` (seen live, Plan 12). A quoted value is one token.
    cmd = re.sub(r'"[^"]*"|\'[^\']*\'', 'Q', cmd)
    m = re.search(GIT_CALL + GIT_MOVES + r'\b', cmd)
    if m:
        return m.group(1)
    if re.search(r'(?:^|[;&|(]\s*|\s)git\b[^;|&]*\bbranch\b[^;|&]*\s-[dDmMcCf]', cmd):
        return 'branch'
    return None


if worktree:
    base = cwd or worktree
    if tool in WRITE_TOOLS:
        w = os.path.realpath(worktree)
        resolved = resolve(file_path, base)
        if not (resolved == w or resolved.startswith(w + os.sep)):
            deny(f"Engineer and QA work only inside the ticket's worktree at {worktree} — get_ticket names it. "
                 f"This path resolves to {resolved}, which is outside it. Write to the worktree's copy of the file instead.")
    elif tool == 'Bash':
        sub = git_offender(command)
        if sub:
            deny(f"Agents never run git that changes anything (git {sub}). Foreman commits your work to the "
                 "ticket's branch when you write your notes; a checkout, reset or stash here would lose it. "
                 "Reading git — status, diff, log, show — is fine.")
        offender = worktree_bash_offender(command, base, worktree)
        if offender:
            deny(f"This command writes to {offender}, which is outside the ticket's worktree at {worktree}. "
                 "Work only inside the worktree; it is already your working directory.")


# 4. QA writes tests; it does not write the code those tests judge. Keyed on
# agent_type, which the CLI sets to the namespaced agent name for a subagent
# call, or on FOREMAN_ROLE, which Foreman's runner puts in the spawn env now
# that the role is the session's main thread and there may be no agent_type
# at all.
#
# The path patterns are a convention, not a proof: a project that keeps tests
# somewhere unusual will see a legitimate write denied. That is the safe
# direction to be wrong — the deny is loud, and QA marks the criterion
# not_verified rather than silently patching the source.
TEST_PATH = re.compile(r'(\.test\.|\.spec\.|_test\.|test_|/tests?/|__tests__/|/spec/)')


def qa_bash_offender(cmd):
    """The first write target that does not look like a test path, or None.

    In-place editors are refused outright: QA has no legitimate reason to sed
    a file in place, and recovering their target reliably is not something a
    hook should attempt.
    """
    if in_place_edit(cmd):
        return 'an in-place edit'
    for t in shell_targets(cmd):
        if t == '/dev/null':
            continue
        if not TEST_PATH.search(t):
            return t
    return None


if agent_type == 'foreman:qa' or role == 'qa':
    if tool in WRITE_TOOLS and not TEST_PATH.search(file_path):
        deny("QA writes tests, not the code under test. This path does not look like a test file. "
             "If a criterion cannot be checked without changing source, that is a failed or not_verified "
             "result — report it, do not fix it.")
    elif tool == 'Bash':
        offender = qa_bash_offender(command)
        if offender:
            deny(f"QA runs tests through the shell but does not write through it — this command writes to {offender}. "
                 "Create test files with Write, which is already scoped to test paths. If a criterion cannot be "
                 "checked without changing source, that is a failed or not_verified result.")

sys.exit(0)
