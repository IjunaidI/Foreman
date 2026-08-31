---
description: Run BA against a Foreman ticket
---

Delegate to the `ba` subagent using the Task tool, with `subagent_type: "foreman:ba"`
and this prompt:

    Write requirements for Foreman ticket $1.

Do the analysis in that subagent, not here. The `foreman:ba` subagent carries the tool
allowlist this pipeline depends on; work done in the main session would run with
every tool granted. When it returns, report only what it wrote — the criteria,
the assumptions, and any question it raised.
