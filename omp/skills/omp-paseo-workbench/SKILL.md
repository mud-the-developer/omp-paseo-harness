---
name: omp-paseo-workbench
description: >-
  Lead Paseo agents and complex native delegation: profiles, briefs,
  workspaces, waiting, reports. Use before creating, prompting or archiving a
  Paseo agent or workspace, or for parallel writers, isolation or integrating
  subagent work.
---

# OMP and Paseo workbench

The global instructions say when to delegate; this skill says how. If your prompt starts with `WORKBENCH_WORKER`, do only your slice and report back; start no agents and ask the user nothing.

## Brief

Start each agent's prompt with `WORKBENCH_WORKER` followed by a self-contained brief. A native subagent does not get `AGENTS.md`, and no agent sees your conversation. Give the goal and acceptance, exact inputs and revision, settled decisions, edit authority (read-only or the paths it owns), the artifact language, skills to read by resolved path, the checks it may run (shared builds and tests stay with you) and what to return: status, evidence, changed paths, checks run, blockers. State its limits: no agents of its own and no questions to the user. Destructive actions, exposing or copying secrets, paid non-subscription charges, pushes, uploads and other external publishing need the user's authorization: name the authorized action and its scope in the brief, never credential values or private grants; without it the worker stops and reports to you. Tell planners and reviewers not to edit files. Do not forward secrets or whole transcripts.

## Paseo agents

Keep lookups, questions and contained edits direct, and keep native subagents for read-only scouting and small slices. Call `list_profiles` and choose each stage by its `notes`; do a stage yourself when you already run that profile's model. Pass the profile's provider and model as `provider/model` with its thinking option, and set a mode only when the profile names one, because an unattended agent cannot answer permission prompts.

Create a Paseo agent in your own workspace by leaving `workspaceId` out, a sole builder included, and do not edit that checkout while the builder works. For work in another directory, call `list_workspaces` with `includeBackground: true` and pass the `workspaceId` that matches. Create a workspace only when none matches or for concurrent writers, who each get a worktree workspace, and pass `background: true` so it stays out of the user's sidebar, or `false` when the user wants to watch it. This overrides the advice in `paseo` and in the tool description to leave `background` out.

In Paseo sessions the default Collapse turns view folds the earlier replies of a finished turn and keeps the last one. That is why the wait message is one line with no partial results, and why a reply after the report in the same turn, for example after an Advisor note, gives the full updated report. Verify the integrated result yourself, then archive the agents you created. Report which profile did each stage.

## Paseo's own skills

With Paseo's skills installed (`paseo`, `paseo-advisor`, `paseo-committee`, `paseo-handoff`), `paseo` is the tool reference and the global instructions and this skill still decide when to delegate and to which profile; a profile the user names wins. Every profile here uses the `omp` provider, so read the part of a profile's model before the first `/` as its provider family.

- An advisor or a committee is analysis: add the skill's no-edits suffix to the `WORKBENCH_WORKER` brief, and archive those agents after you report their result, unless the user asks to keep one.
- Form a committee only when the user asks for one or after two failed attempts at the same problem; it then stands in for the plan stage, which is otherwise one agent.
- A handoff gives the task away: write its briefing without `WORKBENCH_WORKER` so the receiver can lead, stop working on that task, leave its checkout to the receiver, and do not wait for, verify or archive the receiver or its workspace.

## Native subagents

Keep tightly coupled work and contained multi-file changes direct. Read [native delegation](references/native.md) before you run concurrent writers, replace or retry an uncertain dispatch, or integrate isolated results. Before compaction, save agent and task handles, decisions and the next action in task state.
