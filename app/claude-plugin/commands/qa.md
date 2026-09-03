---
description: Run QA against a Foreman ticket
---

Delegate to the qa subagent using the Task tool, with `subagent_type: "foreman:qa"`
and this prompt:

    Test Foreman ticket $1 against its acceptance criteria and write the report.

Do the work in that subagent, not here. The `foreman:qa` subagent carries the
tool allowlist this pipeline depends on — in particular it has no `Edit`, and a
hook denies it writing to anything that does not look like a test file, so it
cannot quietly change the code it is testing. When it returns, report only the
verdict and the per-criterion results.
