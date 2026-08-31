---
description: Run Engineer against a Foreman ticket
---

Delegate to the engineer subagent using the Task tool, with
`subagent_type: "foreman:engineer"` and this prompt:

    Implement Foreman ticket $1 against its approved acceptance criteria.

Do the work in that subagent, not here. The `foreman:engineer` subagent carries
the tool allowlist this pipeline depends on; work done in the main session would
run with every tool granted. When it returns, report only what it recorded — the
criteria it covered and anything it could not finish.
