---
name: omp-paseo-workbench
description: Read before staged work, delegation, review or managing Paseo agents.
---

# OMP and Paseo workbench

`WORKBENCH_WORKER`: assigned slice only. Report to parent; no agents or user questions.

## Native subagents first

Follow OMP delegation rules: `scout` discovers, `sonic` handles mechanical work, `task` implements. Leave models and effort unset. A builder is optional.

At most four live workers including queued/resumed. Read [native rules](references/native.md) before parallel writes, uncertain retries/replacements or isolated integration. Record handles at dispatch and update decisions, Carbon use and next action as they change. After compaction recover them before retrying; visible history may not be in model context.

## Staged work

Stage open designs, multiple subsystems or material risk at any size. Quote acceptance criteria verbatim. Own the minimal plan, callers, inputs, failures, compatibility, integration and checks. Resolve read-only plan review before edits. Only mirroring one predetermined, reversible low-risk setting as the sole trigger waives plan review. Never skip requested reviews. Parallel writers need disjoint paths and separate confirmed checkouts.

## Review

Independent final diff review is mandatory for staged work, including direct edits and the exception above. Otherwise review only on request; verify directly and disclose absent review.

Establish actual authors and model switches, including the lead if it edited the work. For each independent native `task` review, start the item's `task` text with a line like `Authors: gpt,claude`. List only contributing families (`gpt`, `claude`, `gemini`), once each. Refresh after fixes. Never put it in shared `context`, `steps` or advice. Split the patch if all families contributed.

- `plan-review`: pin `anthropic/claude-opus-5-6:high` for GPT/Gemini plans. For Claude pin `antigravity-acp-provider/gemini-helium:xhigh`; alternative `openai-codex/gpt-6.3-astra:high` only when GPT is enabled.
- Diff: GPT → `reviewer-claude` (Helium then Opus); Claude → `reviewer` (Helium then enabled Astra). Only here omit `model`: the extension pins the first eligible candidate.
- Gemini diff: pin `reviewer-claude` to Opus or `reviewer` to enabled Astra. Mixed: pin an uninvolved family (Helium for GPT+Claude) or split by author. Use exact selectors above.
- OMP caps a subagent's effort at its parent's. Before dispatching a planner or reviewer, write your reviewer's level (`xhigh` for Helium, else `high`) to `agent://<your id>/effort` if yours is lower, and dispatch only after that write returns: in one parallel batch the reviewer can start first, at the lower level. Before the write, read your configured level in bash: `jq -rs 'map(select(.type=="thinking_level_change"))|last|.configured//.thinkingLevel' "$PI_SESSION_FILE"`. Once the review settles, read it again and write back that exact first value, unless the user changed it meanwhile. Never guess it or default to `auto`. Check the reported level.

Verify actual authors, reviewer and model switches. The guard checks declarations, not provenance. For unmarked native reviews or unknown authors report “independence not established”. Neither these nor quota notices or same-family results count. Retry fresh only with an unused eligible pin (Helium may check non-Gemini plans), else report missing review.

Give scope, criteria, decisions, prior findings and exact patch including new files (`git://diff` in target checkout or `pr://<N>/diff`; scoped patch for nested/shared trees). No shell. Require severity, location, evidence and fix. Separate unrelated issues; criteria override exclusions. Verdict first unless structured order applies.

Return defects to builder or reselect by author after own fixes. Re-review final patch including fixes. After two fix rounds report remaining defects. Require clean independent review and verified fixes; separate latest verdict from each fix's evidence and open issues.

## Optional decision check

Off by default. Lead only, once across interfaces and handoffs, only for costly design risk, two failed fixes of one defect or conflicting diagnoses. Read [decision rules](references/decision.md) first. Carbon never replaces review or backs up Helium.

## Brief

Workers lack history and global rules. Give goal, criteria, revision, decisions, language, allowed paths, skills and checks. Keep shared checks. No agents or user questions; planners/reviewers read only. Destruction, secrets, extra charges or publishing need explicit user authority. Pass only authorized scope, never credentials, private grants or transcripts. Check compliance, status, evidence, changes, checks and blockers.

## Paseo agents

Only on request. Read [Paseo rules](references/paseo.md) before starting or archiving one. Never archive a workspace.

## Report

Close todos; report changes, checks and results, actual reviewer and independence, and unverified scope.
