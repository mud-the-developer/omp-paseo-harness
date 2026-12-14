# Model harness: a few lines per model family

[README](../README.md) · [Routing](routing.md) · [Paseo](paseo.md) · [Gemini route](gemini-acp.md)

Models from different vendors fail in different ways under the same instructions. The harness adds a short rule set to the system prompt, chosen by the model the session runs on. It has two parts:

- [`omp/model-harness.json`](../omp/model-harness.json), installed to `~/.agents/model-harness.json`: the rules.
- [`omp/extensions/model-harness.ts`](../omp/extensions/model-harness.ts), installed to `~/.omp/agent/extensions/`: the OMP extension that selects the rules and recognizes repeated skill reads.

## What the model sees

On `before_agent_start` the extension takes the first profile whose `match.providers` and `match.models` both match the session's model and appends one block to the system prompt:

```md
## Model Harness (Claude)
- Finish work and checks unless blocked, awaiting a user decision or a later asynchronous result.
- Batch independent reads. Use ranges for long files; stop once evidence settles the question.
```

Only the heading and the rules are sent. `id` and `sources` stay in the file. A block that is already in the prompt is not added again, and a model that matches no profile gets nothing.

For a full `skill://name` read on the main branch, the extension looks back at most 128 entries on that branch. An identical earlier result can be reused, even if only the host's repeated-read notice changed. A change in the body, compaction or a branch summary prevents reuse. Use `skill://name:raw` to see the full text again. The extension stores no copy across sessions.

## The rules file

```json
{
  "version": 1,
  "profiles": [
    {
      "id": "codex-astra",
      "match": {
        "providers": ["openai-codex", "openai", "azure", "github-copilot"],
        "models": ["gpt-6.3-astra"]
      },
      "sources": ["https://…"],
      "heading": "GPT Astra",
      "rules": ["If blocked, try another authorized method. Preserve the goal, verify and name remaining blockers.", "…"]
    }
  ]
}
```

- Matching ignores case. `*` matches any run of characters, so `claude-opus-*` covers every Opus version.
- The first matching profile wins. Order the list from specific to general.
- Both lists must match. Claude Opus served through Antigravity gets the Claude rules because the `claude` profile lists that provider.
- Without `heading` the block is titled `Model Harness (<id>)`.
- `MODEL_HARNESS_PATH` points the extension at another file.

The extension reads the file again when its modification time changes, so an edit reaches open sessions on their next turn. A missing or unreadable file turns the harness off without failing the session.

## Why these rules

**Keep it thin.** Every line is paid for on every request and competes with the task. A rule belongs here only when it answers a habit of one model family. What applies to every model, such as when to ask for approval and how to delegate, lives in the [global instructions](../omp/instructions/AGENTS.md).

| Family | Lines | Where they come from |
| --- | --- | --- |
| GPT-6.3 Astra | 5 | Keep the goal and verify, announce a change of method or scope before making it, disclose flaws and unguided choices, weigh a challenge on its merits, and do not wait inside `eval`. The sources follow this table. |
| Claude Fable, Opus, Sonnet, Haiku | 2 | Finish the task, but allow a stop for a real blocker or an asynchronous result. Batch independent reads and stop when the evidence settles the question. |
| Gemini 4 | 4 | Limit repeated tool output, batch independent lookups, test concrete defect hypotheses and finish requested verification. |

Where the five Astra lines come from:

- **Keep the goal, weigh a challenge.** The first and fourth line follow the task-completion and independent-judgment advice in the [Astra guide](https://developers.openai.com/api/docs/guides/latest-model/gpt-6.3-astra#prompting-best-practices). Keep the goal and verification, not a rigid procedure.
- **Say it before changing course.** The second line follows the progress-update advice in the same guide: flag a change of direction while the user can still weigh in. It asks for one line with the next tool call, because a reply without a tool call ends the turn.
- **Disclose in the final answer.** OpenAI's [system card](https://deploymentsafety.openai.com/gpt-6-3-astra) reports that this model leaves obstacles out of its final answer more often than GPT-6 Astra did. Codex adds lines for this and for challenges to its own [model prompt](https://github.com/openai/codex/blob/main/codex-rs/models-manager/models.json). OMP does not send them.
- **Do not wait inside `eval`.** *From source:* with `eval.autoBackground.enabled` off, the default, OMP does not interrupt a running cell, so a user message sent meanwhile is delivered only after the cell returns. A `wait` call ends early instead.

Two choices in the Claude rules are worth knowing before you edit them:

- **Avoid absolutes.** Anthropic's [Fable guide](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-fable-5-2#finish-the-whole-task) discusses literal instruction following. The rules allow a justified stop.
- **Paseo can deliver a result after the turn.** A lead can end its turn while waiting for a requested agent instead of polling or duplicating the work.

Only the second Astra line was checked for effect, in a small comparison of fresh Astra `medium` sessions, four with the line and four without per task. When missing data forced a smaller scope, sessions with the line announced it before writing the result in 4 of 4 runs and sessions without it in 0 of 4. When a required tool failed at the start, both announced the switch in 4 of 4. On both tasks, all runs completed the task and disclosed the obstacle in the final answer. The other rules were not measured: the tests only check that the right block reaches the right model.

## Adding or changing a family

1. Add a profile, or widen `match.models`, in `omp/model-harness.json`.
2. Run `bun test`. One test walks every model named in `omp/config.yml` and `paseo/config.json` and fails when one gets no rules, which is how a new lead model without a profile is caught.
3. Install, and prefer a new session for a changed rule set.

That last point is about Claude Fable. Its thinking blocks are bound to the system prompt, so they cannot be replayed after the prompt changes. *From source:* OMP asks the API to drop the bound blocks and retries without them if that is refused. This was not observed in a session.
