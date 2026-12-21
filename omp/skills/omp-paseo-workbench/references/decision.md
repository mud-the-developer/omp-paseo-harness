# Carbon decision check

Only the lead may spend one attempt across phases, follow-ups, compaction, handoffs and both interfaces. Record it before dispatch. Do not resume, retry or repeat it in Paseo. If unavailable or inconclusive, report that and continue independent work. It grants no approval and neither replaces review nor backs up Helium: both share a Gemini quota.

Send one native `decision-check` alone without `model`, `tools` or `steps`. Start its `task` with exactly one trigger followed by the decision:

- `[design-risk]` before a cross-component design whose reversal would discard substantial work.
- `[two-failed-fixes]` after two concrete fixes fail on the same defect.
- `[conflicting-diagnoses]` when evidence-backed diagnoses imply incompatible fixes.

Only on explicit request, use Paseo `second-opinion` instead via `create_agent`. Begin `initialPrompt` with `WORKBENCH_WORKER`, then the trigger and decision. Both dispatches spend the same lead request's attempt. Carry that fact across handoffs and follow-ups; a new session has no shared counter. No CLI bypass, resume or retry. Elapsed time, slow builds, routine diffs and quota exhaustion do not qualify. Give goal, constraints, paths, observations and attempted fixes. Ask for a counterexample and the smallest decisive check. Verify it. This does not extend the review-fix limit.
