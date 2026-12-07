# Routing: roles, fallback and the Advisor

[README](../README.md) · [Model harness](model-harness.md) · [Paseo](paseo.md) · [Gemini route](gemini-acp.md)

Everything on this page is set in [`omp/config.yml`](../omp/config.yml). Statements marked *from source* were read in the OMP 19.2.1 source and not observed in a session.

## Three subscriptions, three providers

| Subscription | OMP provider | Models used here |
| --- | --- | --- |
| Claude | `anthropic` | Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5 |
| ChatGPT (Codex) | `openai-codex` | GPT-6.2 Sol, GPT-6.2 Astra |
| Google Antigravity | `antigravity-acp-provider` | Gemini 4 Neon, Gemini 4 Hydrogen |

Roles name the provider on purpose. `openai/…` and `google/…` are pay-per-token API routes, and they become selectable as soon as an API key is in the environment. A role written as `openai-codex/gpt-6.2-sol` cannot drift onto one.

## Roles

A role value is a comma list. OMP picks **the first candidate whose provider is enabled and has credentials**. It does not check that a request would succeed; that is what the fallback chains are for.

| Role | Candidates, in order | Who uses it |
| --- | --- | --- |
| `default` | Fable 5.2 `medium` | The lead of every new session |
| `slow`, `plan` | Fable 5.2 `max` | Hard problems, plan mode |
| `task` | Sol, Opus 5.5, Neon | Implementation subagents |
| `smol` | Sol, Haiku 5.5, Hydrogen | `scout` and `sonic` subagents, commit messages |
| `review` | Astra `high`, Neon `high`, Fable `max` | The `reviewer` subagent |
| `review_claude` | Opus 5.5 `high`, Neon `high` | The `reviewer-claude` subagent |
| `prewalk` | Sol `high`, Sonnet 5.5 `high` | The target of `/prewalk` |
| `judge` | Haiku 5.5 | OMP's internal classifier |
| `advisor` | Astra `high`, Opus 5.5 `high` | The Advisor |

**The lead is Claude and the hands are GPT.** Anthropic recommends Fable 5.2 for directing subagents and suggests starting at `medium` ([Which Claude model should you build with](https://claude.dev/blog/which-claude-model-should-you-build-with/)). Fable has a weekly limit of its own inside the Claude subscription, so the work it hands out goes to another subscription: `task` and `smol` start on Sol.

**Choose the native reviewer by the writer's model family.** For GPT-authored changes, use `reviewer-claude` (starts on Opus 5.5); for Claude-authored changes, use `reviewer` (starts on Astra); for Gemini-authored changes, either. Check which model actually ran, since fallback can change families. If the reviewer ran on the writer's family, report that the review was not independent and rerun it on another family when quota allows. The separate Paseo review profiles are used only on request.

**The Google route comes last in every list.** It runs through an ACP bridge that cannot set `tool_choice` or a response format, and a short review took 25 to 72 seconds on the workstation this comes from. It is a fallback and a reviewer, not a worker.

## Fallback chains

`retry.fallbackChains` says where a session goes when its model fails. A key is a model, optionally with a thinking level, or a role name. Entries carry no level, so the session keeps the level it had.

| Session starts on | Used by | Moves to |
| --- | --- | --- |
| Fable 5.2 | `default`, `slow`, `plan` | Opus 5.5 → Astra → Neon |
| Astra | Paseo `build` and `second-opinion`, `reviewer`, Advisor | Opus 5.5 → Neon |
| Opus 5.5 | Paseo `plan`, `reviewer-claude` (`review_claude`) | Astra → Neon |
| Haiku 5.5 | Paseo `quick` | Sol → Hydrogen |
| Neon at `xhigh` or `max` | Paseo `review` | Opus 5.5 → Astra |
| Neon at `high` or below | Paseo `routine-review` | Sol → Sonnet 5.5 |

How the chains are read:

- **Fable goes to Opus first.** When only Fable's weekly limit is gone, the lead stays on Claude. Astra and Neon follow when the whole Claude subscription is out.
- **The two review profiles share a model, so their chains are split by thinking level.** The key `…gemini-4-neon:xhigh` matches sessions at `xhigh` or `max`; the key without a level matches the rest. A deep review falls back to Opus 5.5, a quick one to Sol.
- **Sol has no key.** Subagents move to the next candidate of their role instead: `task` goes Sol → Opus 5.5 → Neon, `scout` and `sonic` go Sol → Haiku 5.5 → Hydrogen. A Sol key would force one chain on both.
- **A model key wins over a role key.** If Astra fails in `reviewer`, its chain goes to Opus 5.5, not the next candidate in `review`. If Opus 5.5 fails in `reviewer-claude`, its chain goes to Astra, not the next candidate in `review_claude`.
- **`default` is for models without a key**, such as a session moved to Sol by `/prewalk`, or a model picked by hand. Without it, a Sol session whose Codex connection was down only retried.
- **`judge` has a chain so that OMP does not add its own.** Without the key OMP appends built-in judge candidates from other providers.

*From source:* when a chain is used up, OMP continues with the chain of the model it is on and skips models that already failed. A session that moved does not move back when the quota returns; use `/switch` or open a new session.

### Switching before the quota runs out

```yaml
retry:
  usageAwareFallback: true
  usageReservePct: 10
  usageReservePolicy: auto
```

Before each request OMP reads the quota report for the session's model. When every login of that provider is exhausted or within the last 10%, it switches to the next candidate in the chain.

- **The Antigravity models depend on this.** When its quota is gone, `agy` does not fail. It returns the line `⚠ Individual quota reached` as a normal answer, and the ACP extension does not treat that as an error. Without `usageAwareFallback`, a Neon session answered with that line and ended. With it, the same session was answered by Sol.
- **The reserve is 10%, not 0.** Quota reports can be five minutes old. With a reserve of 0, a review agent that started on Neon with 1% left ended on the quota line after six tool calls.
- **The policy is `auto`.** The default, `confirm`, asks before switching inside the reserve. An agent that runs unattended would stop at that question.
- *From source:* a candidate that is exhausted or inside its reserve is skipped, a candidate without a quota report is taken as it is, and when no candidate is left the request goes to the current model. So the reserve is spent when everything else is gone.

## The Advisor

```yaml
advisor:
  enabled: true
  reviewMode: agent-end
  syncBacklog: strict
```

A second model is attached to every main session. It reads the lead's transcript, thinking included, checks things itself with `read`, `grep` and `glob`, and answers with a `nit`, a `concern` or a `blocker`. On a `concern` or worse after the final answer, OMP wakes the lead to continue. It is there to catch early stops and thin verification.

- **It is from another family.** The lead is Fable, so the Advisor is Astra, then Opus 5.5. With the role left empty OMP falls back to the `slow` role, which is the lead's own model. The exception is a session that itself runs on Astra, such as a Paseo `build` or `second-opinion` agent: there the Advisor is the same model as the lead.
- **It reviews once, at the final answer** (`agent-end`). The default sends the transcript after every round of tool calls.
- **`strict` holds the end-of-turn signal until the review is in.** Without it, a Paseo agent was shown as finished at its first answer and went back to work seconds later, and whoever read the result in between got the answer from before the fix. With it, `paseo wait` returned 7 seconds later than the first answer when there was no advice, and 12 seconds later when there was. *From source:* the wait has no upper bound and ends on abort, failure or quota exhaustion.
- **It is read-only and on main sessions only.** Subagents do not get one.
- **Do not put an Antigravity model in the `advisor` role.** With its quota gone, the Advisor received the quota line, gave no advice, and the lead saw no failure. This configuration does not rule that out entirely. *From source:* the Advisor follows the fallback chains too, and a model key wins over a role key, so when Astra and Opus 5.5 both fail it reaches Neon at the end of the Astra chain.
- **Advice is not an instruction.** An agent whose system prompt said "fix only the first bug" declined a `blocker` about the second bug and reported it instead.
- **If you reply after advice, give the whole report.** The woken lead answers in the same turn as its first answer, and Paseo's default Collapse turns view keeps only the last reply of a finished turn. The global instructions therefore ask for the full updated report whenever a turn is answered a second time. Before that sentence was there, the lead answered a `concern` with the correction alone. *From source:* no Advisor setting holds the first answer back until the review is in.

Turn it off with `advisor.enabled: false`, or for one session with `/advisor`.

## Compaction

```yaml
extendedContext: true
compaction:
  thresholdTokens: 300000
  keepRecentTokens: 48000
  modelThresholds:
    openai-codex/gpt-6.2-sol: f380000
    openai-codex/gpt-6.2-astra: f400000
```

Sessions compact at a fixed size: 300K tokens for Claude and Gemini, 380K and 400K for the two GPT models, keeping the most recent 48K. Without these values a model with a 1M window compacts only at 85% of it.

`extendedContext` is what lets a session grow that far. OMP describes the setting as "Use larger context windows where supported; may incur premium pricing", and with it off OMP keeps models inside their standard-pricing window. If you pay per token, set it to `false` in `omp/config.yml` before you install.

## Things that are easy to get wrong

- **`/model` overwrites the default role.** Picking a default model in the selector saves it to `modelRoles.default`. Use `/switch` to change one session, and run the installer again to restore the role.
- **`prewalk.into` must be an alias.** A comma list there is not resolved, so the candidates live in `modelRoles.prewalk` and `into` says `@prewalk`.
- **Some requests have no fallback.** A `/btw` side question goes to the session's current model only.
- **A provider switch inside a session is not free.** Thinking is carried over as text and the prompt cache starts again.
- **The merge never removes a key.** If you delete a chain from `omp/config.yml`, the installer leaves it in your file. Remove it by hand.

## Adapting to your subscriptions

OMP skips role candidates whose provider has no login, so much of this works unchanged. What does not:

**No ChatGPT (Codex).** Nothing to edit if there is no Codex login. `task` runs on Opus 5.5, `scout` and `sonic` on Haiku 5.5, `/prewalk` on Sonnet 5.5, the `reviewer` on Neon (Fable without the Gemini route), the Advisor on Opus 5.5. In Paseo, point `build` at `anthropic/claude-opus-5-5` and move or delete `second-opinion`, which exists to ask a non-Claude model. If the subscription ended but the login is still stored, every role that lists GPT first keeps starting there. Disable the provider in your own `~/.omp/agent/config.yml`. The installer does not manage this key, so it leaves your list alone:

```yaml
disabledProviders:
  - openai-codex
```

**No Claude.** `default`, `slow` and `plan` name only Fable, so set them to a model you have, for example `openai-codex/gpt-6.2-astra:medium` and `:max`. Set the same model as the default in `paseo/config.json` (`agents.providers.omp.additionalModels`), repoint the `plan` and `quick` profiles, and pick an Advisor from a family other than the new lead's. This case was not run.

**No Gemini route.** Role candidates on `antigravity-acp-provider` are skipped. The Paseo profiles `review` and `routine-review` name Neon directly, so point them at another family: `anthropic/claude-opus-5-5` for `review`, which checks what Astra built, and `openai-codex/gpt-6.2-astra` for `routine-review`, which checks what the Claude lead changed. Both have a fallback chain of their own, which Sol does not.

After any change, run `bun test`. It fails when a role, a chain, a profile and the harness rules disagree, for example when a profile names a model that has no chain or no rules.
