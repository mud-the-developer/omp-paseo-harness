# Model harness: a few lines per model family

[README](../README.md) · [Routing](routing.md) · [Paseo](paseo.md) · [Gemini route](gemini-acp.md)

Models from different vendors fail in different ways under the same instructions. The harness adds a short rule set to the system prompt, chosen by the model the session runs on. It has two parts:

- [`omp/model-harness.json`](../omp/model-harness.json), installed to `~/.agents/model-harness.json`: the rules.
- [`omp/extensions/model-harness.ts`](../omp/extensions/model-harness.ts), installed to `~/.omp/agent/extensions/`: an OMP extension of about ninety lines that picks a rule set and appends it.

## What the model sees

On `before_agent_start` the extension takes the first profile whose `match.providers` and `match.models` both match the session's model and appends one block to the system prompt:

```md
## Model Harness (Claude)
- Finish the work you owe before ending the turn: work through ordinary obstacles (errors, timeouts, empty results). End early only for a real blocker, an approval or decision that belongs to the user, or a result that can arrive only after the turn ends.
- Deliver the requested scope and report only the checks you ran.
```

Only the heading and the rules are sent. `id` and `sources` stay in the file. A block that is already in the prompt is not added again, and a model that matches no profile gets nothing.

## The rules file

```json
{
  "version": 1,
  "profiles": [
    {
      "id": "codex-6.2",
      "match": {
        "providers": ["openai-codex", "openai", "azure", "github-copilot"],
        "models": ["gpt-6.2-sol", "gpt-6.2-astra"]
      },
      "sources": ["https://…"],
      "heading": "GPT-6.2",
      "rules": ["Verify the requested outcome; name blockers."]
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
| GPT-6.2 Sol, Astra | 1 | The [Senpi 6.2 preset](https://github.com/code-yeongyu/senpi/pull/7110) separates confirming the goal from choosing the method. A [CodeRabbit field report](https://www.coderabbit.ai/blog/gpt-6-2-sol-and-astra-review#heading-code-generation-our-hands-on-experience) found that configuration Sol wrote had to be started to know whether it worked. Hence one line about verifying the outcome. |
| Claude Fable, Opus, Sonnet, Haiku | 2 | Anthropic's [Fable 5.2 prompting guide](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-fable-5-2#finish-the-whole-task) recommends a finish-the-task paragraph for agentic work at `medium` effort and below, where the model is more likely to end a turn early. The first rule is that paragraph cut to one line. |
| Gemini 4 | 4 | Google's prompting guidance for agentic workflows, and failures seen in local sessions: one tool call per turn, pausing to ask about optional parameters, repeating a failed call, and stopping at a summary when edits were asked for. |

Two choices in the Claude rules are worth knowing before you edit them:

- **No "never".** The same guide notes that Fable follows absolute wording literally. The rules name the cases in which ending early is right instead of forbidding it.
- **"A result that can arrive only after the turn ends" is there for Paseo.** A lead that hands work to a Paseo agent gets the result as a new message after its own turn ends. A rule that only said "finish before you stop" would push the lead to poll or to do the delegated work itself.

None of this is a measurement. The tests check that the right block reaches the right model; whether a rule changes behavior was not measured.

## Adding or changing a family

1. Add a profile, or widen `match.models`, in `omp/model-harness.json`.
2. Run `bun test`. One test walks every model named in `omp/config.yml` and `paseo/config.json` and fails when one gets no rules, which is how a new lead model without a profile is caught.
3. Install, and prefer a new session for a changed rule set.

That last point is about Claude Fable. Its thinking blocks are bound to the system prompt, so they cannot be replayed after the prompt changes. *From source:* OMP asks the API to drop the bound blocks and retries without them if that is refused. This was not observed in a session.
