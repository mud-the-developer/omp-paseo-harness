---
name: omp-paseo-workbench
description: >-
  How to delegate: native subagents, staged plan/build/review, choosing the
  reviewer, briefs, and Paseo agents when the user asks for one. Read before
  work with an open design, several subsystems or material risk, before
  delegating, before starting or archiving a Paseo agent, and before reporting
  a code or behavior change done.
---

# OMP and Paseo workbench

The global instructions say when to read this skill; this skill says how to delegate. If your prompt starts with `WORKBENCH_WORKER`, do only your slice and report to the parent agent; start no agents and ask the user nothing.

## Native subagents first

Delegate through the native `task` tool as OMP's own delegation guidance directs; this skill does not require a separate builder. Use `scout` for read-only discovery, `task` for bounded edits and `reviewer` or `reviewer-claude` for review. Run at most four live workers across calls, queued and resumed ones included. Read [native delegation](references/native.md) before you run concurrent writers, replace or retry an uncertain dispatch, or integrate isolated results. Before compaction, save agent and task handles, decisions and the next action in task state.

## Staged work

For work with an open design, several subsystems or material risk, write the plan yourself, or with the user when a decision is theirs. The plan quotes the user's acceptance criteria unchanged, states the scope (which callers, inputs and failures count) and the smallest design that meets it, and adds no hardening the criteria do not ask for. Scope may narrow only what the criteria leave open: a case the user's guarantee covers stays in scope however unlikely, and a change to existing behavior is in scope. Before the first edit, have a reviewer check the plan read-only and resolve its in-scope findings. Build it yourself or in `task` subagents as OMP's delegation guidance directs; give concurrent writers disjoint file ownership, each in its own confirmed isolated checkout. The plan review does not replace the final diff review below. You own integration and the final check.

## Review

Before you report a code or behavior change done, including one you made directly, have a reviewer check the diff read-only. Skip this for documentation, comments, formatting and renames.

Pick the reviewer by the family of the model that wrote the change, not your own: `reviewer-claude` (starts on Claude) when a GPT model wrote it, `reviewer` (starts on GPT) when a Claude model wrote it, either one for Gemini. Fallback can move a reviewer to another family, so check which model actually ran. A review on the writer's family does not count as independent: say so in the report, and rerun on another family when quota allows.

Give the reviewer the user's acceptance criteria verbatim, the scope, the settled decisions and any earlier findings. Ask it to list findings outside the scope separately, and to flag any exclusion that contradicts the criteria; such a finding counts as in scope. For free-text reviews, ask for the verdict on the first line, then each finding as one item with its severity, location, evidence and fix, without restating the brief. For structured reviews, keep the reviewer's required fields and submission order; present the assembled verdict first when reporting the review. When a subagent built the change, send in-scope findings back to it, so the re-review stays on the other family; if you fix something yourself, pick the re-reviewer by the rule above. Review the final diff again. If a second round of fixes still brings new in-scope findings, stop patching and report them to the user. In the report, keep the reviewer's last verdict apart from defect resolution: list each earlier finding as fixed with the evidence, or open. The change is done only when the last review of the final diff found no in-scope defect and every earlier in-scope finding is verified fixed.

## Brief

A native subagent does not get `AGENTS.md`, and no agent sees your conversation. Give the goal and acceptance, exact inputs and revision, settled decisions, edit authority (read-only or the paths it owns), the artifact language, skills to read by resolved path, the checks it may run (shared builds and tests stay with you) and what to return: status, evidence, changed paths, checks run, blockers. State its limits: no agents of its own, no questions to the user, and report to you. Destructive actions, exposing or copying secrets, charges beyond the existing subscriptions, pushes, uploads and other external publishing need the user's authorization: name the authorized action and its scope in the brief, never credential values or private grants; without it the worker stops and reports to you. A brief never grants more than you hold. Tell planners and reviewers not to edit files. Do not forward secrets or whole transcripts. When the report comes back, check that the worker kept these limits before you accept its work.

## Paseo agents

Start a Paseo agent only when the user asks for one; without the Paseo tools, use the `paseo` CLI only then. Start its prompt with `WORKBENCH_WORKER` and the brief above, except for a handoff. Call `list_profiles` and choose by each profile's `notes`; a profile the user names wins. Pass the profile's provider and model as `provider/model` with its thinking option, and set a mode only when the profile names one, because an unattended agent cannot answer permission prompts.

Create the agent in your own workspace by leaving `workspaceId` out, and do not edit that checkout while it writes; keep one writer per checkout. For work in another directory, call `list_workspaces` with `includeBackground: true` and pass the matching `workspaceId`. Create a workspace only when none matches or for concurrent writers, who each get a worktree workspace, and pass `background: true` unless the user wants to watch it.

A Paseo agent's result arrives as a new message after your turn ends. When the next step depends on it, say in one line what is pending and end your turn instead of polling. Paseo's default Collapse turns view keeps only the last reply of a finished turn, so give no partial results in that line. Verify the result yourself, then archive the agents you created, unless the user asks to keep one. Before you archive an agent, check what archiving stops, archives or removes: it interrupts a running agent, archives its subagents with it and drops its queued messages. Never archive a workspace. Report which profile did each stage.

With Paseo's skills installed, `paseo` is the tool reference and this skill still decides when and how to delegate.

- An advisor or a committee (`paseo-advisor`, `paseo-committee`) runs only when the user asks. It is analysis: add the skill's no-edits suffix to the brief and archive those agents after you report their result, unless the user asks to keep one.
- A handoff (`paseo-handoff`) gives the task away: write its briefing without `WORKBENCH_WORKER` so the receiver can lead, stop working on that task, leave its checkout to the receiver, and do not wait for, verify or archive the receiver or its workspace.

## Report

Close the finished todos and write one completion report: what changed, the checks you ran and their results, which model reviewed and whether that review was independent, and what you did not verify.
