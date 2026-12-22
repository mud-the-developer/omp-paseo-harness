# Routing: roles, fallback and the Advisor

[README](../README.md) · [Model harness](model-harness.md) · [Paseo](paseo.md) · [Gemini route](gemini-acp.md)

The [OMP configuration](../omp/config.yml) is the source for ordinary roles, thinking levels and fallback. The [installer](../scripts/install.mjs) resolves the first candidate of each managed Paseo binding after applying the subscription switch. It reads no account data. Do not copy the Paseo template directly into your home: it contains unresolved roles, not a runnable configuration.

## Three subscriptions, three providers

| Subscription | Provider | Models |
| --- | --- | --- |
| Claude | `anthropic` | Opus 5.6, Sonnet 5.6, Haiku 5.5; a fallback chain also covers manual Fable sessions |
| ChatGPT | `openai-codex` | GPT-6.3 Astra |
| Google Antigravity | `antigravity-acp-provider` | Gemini Helium, Gemini 4 Neon, Hydrogen and optional Carbon |

Provider-qualified selectors distinguish a subscription route from pay-per-token providers. Verify your authentication method separately, especially for the [Gemini adapter](gemini-acp.md).

## Roles

OMP resolves a comma list at runtime. An enabled provider with credentials can still return a quota error. A role beginning with `@` follows another role.

| Role | Candidates in order | Effort |
| --- | --- | --- |
| `default`, `plan` | Opus → Astra → Neon | Opus medium; Astra, Neon high |
| `slow` | Opus → Astra → Neon | xhigh |
| `task` | Opus → Astra → Neon | medium |
| `smol`, `commit` | Haiku → Astra → Hydrogen | low |
| `prewalk` | Sonnet → Astra | high |
| `judge` | Haiku | session default |
| `review` | Helium → Astra, for Claude-authored work | Helium xhigh; Astra high |
| `review_claude` | Helium → Opus, for GPT-authored work | Helium xhigh; Opus high |

The Gemini candidates belong to the installer's `gemini` feature. With `--without gemini`, every `antigravity-acp-provider` entry is dropped from the roles, chains, thresholds and per-call model list, so `review` is Astra and `review_claude` is Opus. Helium is the harness's review choice because it spends less of the Antigravity quota than Neon high; Google itself describes Neon and Carbon as its review models (see [the Gemini route](gemini-acp.md#before-you-start)).

The lead starts at `medium`, where Anthropic's [Opus 5.6 guide](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6#calibrate-effort) says to start. The guide also says a level does not produce the same amount of thinking as on Opus 5.5. The small check below used Opus 5.5 and has not been repeated on 5.6. It ran four read-only tasks (source analysis, plan review, patch review, implementation plan) twice at each level. `medium` and `high` both met all 15 rubric items in both runs, and the median run took 41 s at `medium` and 65 s at `high`. Both levels got full marks, so the check does not show they are equal on harder work. Review pins stay at `high`, except Helium at `xhigh`.

Since OMP 19.8, a subagent never thinks harder than the agent that spawned it: a `medium` lead turns a Helium `xhigh` review into `medium`. The [workbench](../omp/skills/omp-paseo-workbench/SKILL.md) therefore raises the lead's own effort (`agent://<id>/effort`) to the reviewer's level just before dispatch and restores it afterwards. It reads the level to restore from the session file first, because OMP reports only the new level and a lead that guessed left its session on `auto`. Checked on 2026-12-21: from a `medium` lead the review ran at `medium`; after raising the lead to `xhigh` it ran at `xhigh`. Paseo's `review` profile starts a separate session, so it keeps `xhigh` without this step.

The [workbench](../omp/skills/omp-paseo-workbench/SKILL.md) uses a read-only plan check before staged work and a separate check on the final patch. Staged work includes material risk, multiple subsystems or an open design. Only mirroring a predetermined, reversible, low-risk setting can waive the plan check. Other work gets direct verification and a review on request.

**Select the reviewer by the actual author, including model switches.** For a GPT or Gemini plan, pin Opus; for a Claude plan, pin Helium or enabled Astra. For a GPT diff use `reviewer-claude`; for a Claude diff use `reviewer`. For a Gemini diff pin Opus or enabled Astra. For mixed authors, pick an uninvolved family or split the review. The [routing extension](../omp/extensions/review-routing.ts) selects one eligible model before dispatch and prevents a silent retry on another model. A quota notice or a review by an author does not count. Check the model that actually answered.

For independent native reviews put `Authors: gpt` on the first line of each item's `task`, not in `context` or `steps`. List the actual families once each, for example `Authors: gpt,claude` after a Claude lead fixes GPT code. The guard excludes declared authors even when the preferred reviewer is unavailable. It cannot infer authorship. Recheck the actual contributors after fixes. Ordinary reviews without a declaration still run but do not establish independence.

## Fallback chains

Ordinary sessions can move to another subscription. Entries carry no effort, so the current level follows the switch. A model key takes priority over a role key. For example, Astra at low effort goes to Haiku then Hydrogen; other Astra sessions go to Opus then Neon. Neon at high uses Astra then Sonnet, while its xhigh chain tries Opus first. A `judge` entry keeps the built-in judge candidates out. The exact chains are in [config.yml](../omp/config.yml).

### Switching before the quota runs out

OMP uses `usageAwareFallback` with a 3% reserve and `auto` policy. When quota reporting is available, OMP can skip a provider whose logins are all inside the reserve. Reports can lag or be absent. A message announcing exhausted quota is not a review verdict. These ordinary fallback rules do **not** authorize substituting another model for an exact review or advice pin.

## The Advisor

Automatic final-answer review is off. The separate [decision check](../omp/skills/omp-paseo-workbench/references/decision.md) consults Carbon at most once for costly design risk, two failed fixes of the same defect or conflicting diagnoses. Never spend it just because work is long, Helium is out of quota or a review is required. The lead carries the decision across handoffs. The runtime journal covers one parent branch, not other sessions or independent invocations of the Paseo CLI.

## Compaction

The trigger is 300,000 input tokens. Astra has a fixed `f300000` override. The 48,000 recent tokens are a target, not a guarantee: OpenAI remote compaction can replace raw turns in model context even when they remain visible in the transcript. Record dispatches and decisions as they happen. `extendedContext` can incur premium pricing. If you pay by token, review the setting before applying; omitting the key does not clear a previous value.

## Things that are easy to get wrong

- Use `/switch` for one session. Saving a default through `/model` changes a managed role.
- `prewalk.into` must point to `@prewalk`, not a comma list.
- This distribution does not install a local model. Do not assume a side question stays on your machine.
- A provider switch can lose prompt-cache reuse. A switch is not a verified latency or cost saving.

## Adapting to your subscriptions

**Astra missing from the model list.** A menu entry does not register a model with OMP. After signing in to Codex, run `omp models refresh` and check `omp models find gpt-6.3-astra` for the `openai-codex` provider. If it remains unavailable, use the no-Codex configuration below.

**No Codex.** Preview `bun scripts/install.mjs --gpt off`, then append `--apply`. Managed GPT candidates, fallback entries, thresholds, review pins and both launch menus change together. Work already starts on Claude, so what you lose is the Astra fallback. An ordinary install preserves the disabled provider. Use `--gpt on --apply` to reverse it. The switch does not delete logins or edit custom roles.

**More ChatGPT, less Claude.** Move the Astra entry to the front of `slow`, `task`, `smol` and `prewalk` in `omp/config.yml`, then set the `task` chain to Opus → Neon and the `smol` chain to Haiku → Hydrogen. The installer gives the Paseo `build` and `quick` profiles the new first candidates.

**No Claude.** Change the default, plan, slow, task, smol, prewalk, judge and non-Gemini review choices to models you can run. Keep a matching catalog entry for the default and choose a reviewer who did not author the work. The installer cannot substitute for a missing independent family.

**No Gemini.** Install with `--without gemini`. The roles, chains and per-call list lose their Gemini entries, `~/.omp/plugins` is left alone, and the Paseo `review` and `second-opinion` profiles are left out or, when an earlier install wrote them unchanged, removed. Native reviews then pin Opus for GPT work and enabled Astra for Claude work; the Paseo `plan-review` profile can also check GPT work. If none is independent, report the missing review. Do not treat an unavailable adapter as permission to run the author instead.

Run `bun test` after editing and use `bun scripts/install.mjs --audit` to compare the selected files to the installed configuration.
