# Requested Paseo agents

Only on request. Read the `paseo` skill. Use `list_profiles` and each profile's `notes`; an eligible user pick wins. Pass `provider/model` and its thinking option, and a mode only if named. Unattended agents cannot answer permission prompts. Start with `WORKBENCH_WORKER` and the brief, except handoffs. If ordinary OMP lacks host tools, use the documented CLI only for supported operations. For completion notifications or Carbon use a lead with agent-scoped tools; report unavailable rather than inventing a callback or bypassing a gate.

Use `plan` to coordinate, `build` to implement, `quick` for small tasks. For reviews: `plan-review` (Opus) for GPT/Gemini plans, `review` (Helium) for Claude plans or GPT/Claude diffs, including requested quick checks. Preserve mandatory stages. For Gemini diffs use a pinned native non-Gemini reviewer. Apply the mixed-author rule. `second-opinion` (Carbon) requires an explicit request and the [single-attempt rule](decision.md).

These three review and advice profiles can only read and search. Give the checkout, patch and new files. Use `read` with `git://diff` there or `pr://<N>/diff`. No shell or edits.

For your own workspace omit `workspaceId`. Keep one writer per checkout, including yourself. For another directory, call `list_workspaces` with `includeBackground: true` and pass the matching `workspaceId`. Create a workspace only when none matches or for concurrent writers, each in a separate worktree workspace. Set `background: true` unless the user wants to watch it.

A Paseo agent's result arrives as a new message after your turn ends. When blocked on it, say only what is pending and end your turn instead of polling. Verify its result yourself, then archive agents you created unless the user asks to keep one. First check what archiving stops, archives or removes: it interrupts a running agent, archives its subagents and drops its queued messages. Never archive a workspace. Report which profile did each stage.

- An advisor or committee (`paseo-advisor`, `paseo-committee`) runs only on request, never instead of mandatory review. Do not use `second-opinion` as a committee seat. Add the skill's no-edits suffix and archive after reporting the result unless asked to keep the agents.
- A handoff (`paseo-handoff`) gives the task away: write its briefing without `WORKBENCH_WORKER` so the receiver can lead, stop working on that task and leave its checkout to the receiver. Do not wait for, verify or archive the receiver or its workspace.
