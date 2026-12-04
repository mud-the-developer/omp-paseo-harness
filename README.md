# omp-paseo-harness

[![test](https://github.com/mud-the-developer/omp-paseo-harness/actions/workflows/test.yml/badge.svg)](https://github.com/mud-the-developer/omp-paseo-harness/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**A Claude lead, native GPT workers, and read-only review across model families. Paseo agents are opt-in.**

This is the configuration one workstation uses to run three coding subscriptions side by side (Claude, ChatGPT Codex and Google Antigravity) through [OMP](https://omp.sh) and [Paseo](https://github.com/getpaseo/paseo). It ships the config files, an installer that merges them into yours, and tests that keep the pieces consistent.

[한국어](README.ko.md)

```mermaid
%%{init: {"themeVariables": {"fontSize": "15px"}}}%%
flowchart LR
    you([You]) --> lead["Lead<br/>Claude Fable 5.2"]
    advisor["Advisor<br/>GPT-6.2 Astra"] -.-> lead
    lead -- "builds and small slices" --> sub["Native subagents<br/>GPT-6.2 Sol"]
    lead -- "before reporting a code<br/>or behavior change" --> pick{"Who wrote it?"}
    pick -- "Claude or Gemini" --> review["reviewer<br/>GPT-6.2 Astra"]
    pick -- "GPT or Gemini" --> reviewClaude["reviewer-claude<br/>Claude Opus 5.5"]
    lead -. "on request" .-> paseo["Paseo profiles"]

    classDef claude fill:#fbe9dc,stroke:#c2703d,color:#1f2328
    classDef gpt fill:#dff3e8,stroke:#2f8f5b,color:#1f2328
    class lead,reviewClaude claude
    class advisor,sub,review gpt
```

Orange marks Claude and green marks GPT. The Advisor reads the lead's final answer. Either reviewer can start for Gemini-authored changes; the lead checks which model actually ran, since fallback can change families.

## What you get

| Piece | What it does | File |
| --- | --- | --- |
| Roles | The lead starts on Claude Fable 5.2, implementation subagents on GPT-6.2 Sol, `reviewer` on Astra and `reviewer-claude` on Opus 5.5. | [`omp/config.yml`](omp/config.yml), [`omp/agents/`](omp/agents/) |
| Fallback chains | When a model fails or its quota runs low, the session moves to another model, and from there to another subscription, instead of stopping. | [`omp/config.yml`](omp/config.yml) |
| Advisor | A model from another family reads each main session's final answer and wakes the lead when it finds a problem. | [`omp/config.yml`](omp/config.yml) |
| Model harness | An OMP extension appends a short rule set to the system prompt, chosen by model family. | [`omp/model-harness.json`](omp/model-harness.json) |
| Instructions | The approval boundary, a short block that defaults to native delegation, and a skill for staged work, review and requested Paseo agents. | [`omp/instructions/`](omp/instructions/), [`omp/skills/`](omp/skills/) |
| Paseo profiles | Six profiles for requested Paseo agents or handoffs: `plan`, `build`, `review`, `routine-review`, `second-opinion`, `quick`. | [`paseo/config.json`](paseo/config.json) |
| Usage plugin | Shows each Codex login and the Antigravity quota in Paseo's usage list. | [`paseo/plugins/omp-usage/`](paseo/plugins/omp-usage/) |

## What changes once it is installed

Read this before `--apply`. The install changes how your agents behave, not only which files exist.

- **Claude Fable 5.2 becomes the default model.** `modelRoles.default` is replaced, so a new OMP session starts there unless you pick another model.
- **An Advisor runs on every main OMP session**, each OMP agent that Paseo starts included. That is one more review per final answer, and a review can take several model calls because the Advisor reads files itself.
- **Your agents get an approval policy.** The instruction block lets an agent go ahead with commits, local installs and config edits that the request covers, and delegate without asking. It requires your approval for destructive actions, for exposing, copying or committing credentials, for API or compute charges outside a subscription, and for publishing outside the machine such as a push or a deploy. Read [`omp/instructions/AGENTS.md`](omp/instructions/AGENTS.md), and edit it first if your own rules differ.
- **The OMP lead delegates through native subagents, even under Paseo.** For work with an open design, several subsystems or material risk, the lead plans, builds it itself or in native subagents as OMP's own delegation guidance directs, and has a reviewer check the diff read-only. Code and behavior changes get that check before the lead reports them done. The lead starts Paseo agents only when you ask.
- **Paseo's skill selection is set to four skills.** The installer sets `agents.skills.selection` to `paseo`, `paseo-advisor`, `paseo-committee` and `paseo-handoff`, replacing a selection you already have; delete the `skills` key from `paseo/config.json` first to keep yours. This records the choice and copies no skill: you install them from the **Paseo skills** entry in the Paseo app's settings. A skill you deselect is removed only after you confirm it there, while the daemon keeps the files inside the skills it manages the same as the version it ships (*from source*). The `omp-paseo-workbench` skill installed here says how they combine with the delegation rule. See [Paseo's own skills](docs/paseo.md#paseos-own-skills).
- **New OMP agents under Paseo get 22 fewer Paseo tools.** Schedules and heartbeats, workspace scripts, change-request watches, terminals and `archive_workspace` are switched off for the `omp` provider, which cut the first request by about 12% in one measurement. The list replaces a `disabledTools` list you already have; edit it in `paseo/config.json` before you install if you use any of these. See [Paseo tools switched off](docs/paseo.md#paseo-tools-switched-off-for-omp-agents).
- **An ai-memory server registered with OMP is switched off.** If `~/.omp/agent/mcp.json` has an `ai-memory` entry, the installer sets its `enabled` to `false`; without that entry it does nothing. [ai-memory](https://github.com/akitaonrails/ai-memory)'s skills call its CLI, and in one measurement the MCP registration added 11,251 characters to every request. The installer looks only at the entry, not at whether those skills or the CLI are installed: if the MCP server is your only way to reach ai-memory, set `enabled` to `true` in `omp/mcp.json` before you install, which keeps it on. This repository does not install ai-memory; [docs/ai-memory.md](docs/ai-memory.md) says how it was added through its own installer and which of its settings were changed.
- **Extended context is switched on.** OMP describes `extendedContext` as "Use larger context windows where supported; may incur premium pricing". If you pay per token, set it to `false` in `omp/config.yml` before you install. Deleting the line is not enough once it has been installed, because the merge keeps the value you already have.

## Install

You need [Bun](https://bun.sh) (1.4.4 was used; the installer needs `Bun.YAML`), OMP, and a login in OMP for each subscription you have. Paseo is optional.

```sh
git clone https://github.com/mud-the-developer/omp-paseo-harness
cd omp-paseo-harness

bun scripts/install.mjs            # print the plan, write nothing
bun scripts/install.mjs --apply    # write, after backing up what was there
```

Then restart OMP. OMP rewrites `config.yml` itself when you change a setting and the installer does not take OMP's lock, so do not run `--apply` while a session is in `/model` or `/login`. For Paseo:

```sh
paseo reload
paseo plugin install "$PWD/paseo/plugins/omp-usage"
```

`--only omp` or `--only paseo` installs one part. `--home <dir>` installs into another directory, which is how to try it without touching your setup. Paseo loads the plugin from this checkout, so keep the clone where it is. A Paseo plugin runs inside the daemon without a sandbox; this one is under 300 lines, so read it first.

### What the installer changes

| Target | How |
| --- | --- |
| `~/.omp/agent/config.yml` | Merged key by key. Keys you have and this repository does not are kept. A list is replaced whole. When the file changes it is rewritten and loses its comments. |
| `~/.omp/agent/mcp.json` | Only an existing `ai-memory` entry under `mcpServers` gets `enabled: false`, and every other key is carried over. Without the file or the entry, or when the entry is already off, nothing is written. |
| `~/.omp/agent/extensions/model-harness.ts`, `~/.omp/agent/agents/reviewer-claude.md` | Replaced. |
| `~/.agents/model-harness.json`, `~/.agents/skills/omp-paseo-workbench/` | Replaced. |
| `~/.omp/agent/AGENTS.md` | A block between `<!-- BEGIN omp-paseo-harness -->` and `<!-- END … -->` is added, or replaced on a later run. Every byte outside the block is kept. The two marker lines are reserved: a file that mentions a marker anywhere else is refused. |
| `~/.paseo/config.json` | Merged the same way. Profiles and models are matched by `id`: an entry with a managed id is replaced whole, so a field you added to it is gone, and a second entry with the same id is dropped. Other entries are kept, and another model's `isDefault` is cleared. Skipped when the file does not exist. |

The installer removes its earlier managed block from `~/.omp/agent/APPEND_SYSTEM.md` and deletes the file if nothing remains.

Files that existed are copied to `~/.omp/config-backups/omp-paseo-harness-<time>/` first. The installer does not install OMP, Paseo or any plugin, and does not log in anywhere. It reads and rewrites `~/.paseo/config.json`, which holds the daemon's password hash: the value is carried over, and the file and its backup keep the file's permission bits. `~/.omp/agent/mcp.json`, which can hold tokens for other servers, is read and, when the ai-memory entry changes, rewritten the same way. It reads no other credential store. The installer stops before writing if a target is a symbolic link, has a second hard link or is not valid UTF-8, or if the skill folder it installs or its `references` folder is a symbolic link or not a folder; for `mcp.json` those checks apply only when the entry has to change. There is no uninstall: restore the backup for the files that existed, and delete the files the installer created.

## Routing at a glance

**OMP roles**

| Role | Model | Used for |
| --- | --- | --- |
| `default` | Claude Fable 5.2 `medium` | The lead of every new session |
| `slow`, `plan` | Claude Fable 5.2 `max` | Hard problems and plan mode |
| `task` | GPT-6.2 Sol, then Opus 5.5, then Gemini 4 Neon | Implementation subagents |
| `smol` | GPT-6.2 Sol, then Haiku 5.5, then Gemini 4 Hydrogen | `scout` and `sonic` subagents, commit messages |
| `review` | GPT-6.2 Astra `high`, then Neon `high`, then Fable `max` | The `reviewer` subagent |
| `review_claude` | Claude Opus 5.5 `high`, then Neon `high` | The `reviewer-claude` subagent |
| `advisor` | GPT-6.2 Astra `high`, then Opus 5.5 `high` | The Advisor on every main session |

**Paseo profiles (on request, not used for automatic delegation)**

| Profile | Model | The lead picks it for |
| --- | --- | --- |
| `plan` | Claude Opus 5.5 `max` | Planning, architecture, root-cause work |
| `build` | GPT-6.2 Astra `high` | Implementation from a clear brief |
| `review` | Gemini 4 Neon `xhigh` | The review stage of staged work |
| `routine-review` | Gemini 4 Neon `high` | A quick read-only check before any code change is reported done |
| `second-opinion` | GPT-6.2 Astra `max` | A different family's view on a hard problem |
| `quick` | Claude Haiku 5.5 `low` | Lookups, summaries, mechanical changes |

**Fallback**

| Session starts on | Moves to |
| --- | --- |
| Fable 5.2 | Opus 5.5 → Astra → Neon |
| Astra | Opus 5.5 → Neon |
| Opus 5.5 | Astra → Neon |
| Haiku 5.5 | Sol → Hydrogen |
| Neon at `xhigh` or `max` | Opus 5.5 → Astra |
| Neon at `high` or below | Sol → Sonnet 5.5 |

OMP reads the quota report before each request and switches when 10% or less is left, so a session moves on before it hits the wall. [docs/routing.md](docs/routing.md) has the reasons and the edge cases.

## The rules each model gets

The harness is deliberately thin. Approval boundaries and when to delegate live in the global instructions. The `omp-paseo-workbench` skill explains native delegation and how to handle requested Paseo agents. The harness only counters habits specific to a model family.

**GPT-6.2 Sol and Astra**

> Verify the requested outcome; name blockers.

**Claude Fable, Opus, Sonnet and Haiku**

> Finish the work you owe before ending the turn: work through ordinary obstacles (errors, timeouts, empty results). End early only for a real blocker, an approval or decision that belongs to the user, or a result that can arrive only after the turn ends.
>
> Deliver the requested scope and report only the checks you ran.

**Gemini 4**

> Batch independent read, search, and edit tool calls in the same turn instead of issuing one tool call per turn.
>
> For read-only exploration, call tools with available parameters rather than pausing to ask about optional details.
>
> When an observation disproves your current hypothesis, pivot immediately to the next concrete hypothesis; on non-transient errors change strategy instead of repeating the same call.
>
> Do not stop after summarizing findings when the request asks for edits or verification: carry changes and targeted checks through to completion.

[docs/model-harness.md](docs/model-harness.md) explains where each line comes from and how to add a family.

## If you do not have all three subscriptions

A role lists its candidates in order, and OMP skips a candidate whose provider is not logged in. So the configuration degrades by itself in most places, with these exceptions:

- **No Claude login.** `default`, `slow`, `plan` and `judge` name only Claude models. Point them at another model before you start a session.
- **No Gemini route.** The Paseo profiles `review` and `routine-review` name Gemini 4 Neon. Point them at another family: Opus 5.5 for `review`, Astra for `routine-review`.
- **A subscription ended but its login is still stored.** OMP still counts the provider as available. Add it to `disabledProviders`.

The Gemini route needs a third-party OMP extension and a separate login. It is not installed by this repository; [docs/gemini-acp.md](docs/gemini-acp.md) describes the setup closely enough for you or an agent to do it when you want it. [docs/routing.md](docs/routing.md#adapting-to-your-subscriptions) covers the other cases.

## What was checked, and what was not

Checked on one Linux workstation with OMP 19.2.1, Paseo 0.18.2 and Bun 1.4.4:

- With the Gemini quota used up, an agent created from `routine-review` did its work on Sol and one from `review` on Opus 5.5.
- A fake provider that answers 429 was walked through three failing models; the fourth answered.
- The Advisor returned a `blocker` to an agent that had fixed one of two bugs and skipped the tests. The agent woke up, fixed the rest and ran them. The Advisor was Fable 5.2 in that run. Astra, the Advisor shipped here, returned a `blocker` on the same task in 9 seconds.
- A lead given a one-sentence README edit made it directly. Given a data-corruption bug, it read the profiles, started a `plan` agent, ended its turn, built from the plan, started a review agent, and archived both. The lead was Astra at the time, with Paseo profile agents; the Fable lead's staged run with native subagents is in the next items.
- With Paseo's skills installed, a Fable lead ran an advisor, a committee and a handoff the way the instructions described at the time. [docs/paseo.md](docs/paseo.md#paseos-own-skills) has what each run did. The delegation steps have since moved into the `omp-paseo-workbench` skill; one routine-review run with it went as described, and those three have not been run again.
- After delegation moved to native subagents, a Fable lead ran the checks below. A bug fix it handed to a `task` subagent was made on Sol and reviewed by `reviewer-claude` on Opus 5.5; the lead checked the model that ran and that the worker kept the brief's limits. A "review only" request ended without edits or commits. Asked to start a Paseo agent, the lead used the `quick` profile with a `WORKBENCH_WORKER` brief, verified the result and archived the agent; for a folder outside its workspace it created a background workspace and left it. In a staged task (crash-safe saving for a small store), the lead built it itself in the first five runs, one without review and four with review by `reviewer` (Astra) under two successive rule wordings. Once the rules made it state "staged or not" before its first edit, two runs out of two planned, had Sol build, had `reviewer-claude` (Opus 5.5) review Sol's code and `reviewer` (Astra) review the lead's own fixes. That shows the routing, not accepted code: one run's last review found no defect, the other's still returned "incorrect", including a zero-byte store after a kill on first save. With scoped plans and reviews, two more runs got a "no in-scope defect" verdict after two reviews, but rerunning the earlier counterexamples showed one could still leave that zero-byte store when its random temp name was forced, and both replaced a symlinked store with a regular file. With the skill keeping the user's criteria as written, two further runs reported the verdict apart from verified fixes, and one stopped after its second fix round to ask the user; by keeping writes through symlinks, both brought back two of the first run's counterexamples on `/proc/self/fd` paths. In both, the lead sent in-scope findings back to the Sol builder and the re-reviews stayed on Opus 5.5. The rules then stopped requiring a separate builder and left that choice to OMP's own delegation guidance. In two runs after that, the lead stated the task was staged, built it itself and had it reviewed by `reviewer` (Astra); one stopped after its second fix round, the other fixed some findings after one review without a re-review, and both reported the open findings to the user instead of calling the work done. With the final wording and a request that a `task` subagent write the code, the lead had Sol build, sent each round of review findings back to that builder, had `reviewer-claude` (Opus 5.5) re-review twice, and stopped after the second fix round with one finding open. With the path scope written into the request (writes through symlinks kept, `/proc` and similarly contrived paths excluded, a backup that resolves to the store refused), the reviewer no longer counted the contrived paths as findings: the lead built it itself and stopped after the second fix round with two findings open. Separate checks on that result passed: a kill at serialization, at `fsync` or at the rename left the old store whole, a symlinked store was written through, and the aliased backup was refused. A small behavior change stayed direct and was reviewed by `reviewer`.

Rechecked with OMP 19.4.3 and Paseo 0.19.1: the installer was applied to a scratch home, a 0.19.1 daemon started on the result found the `omp` provider available and listed Fable 5.2 with `medium` as its default thinking level, and the usage plugin loaded in that daemon. The community plugin and Gemini rechecks are in [docs/paseo.md](docs/paseo.md#community-plugins-next-to-this-setup) and [docs/gemini-acp.md](docs/gemini-acp.md).

Not checked:

- Whether the harness rules change model behavior. The tests cover that the right block is injected, nothing more.
- Running out of Claude or Codex quota for real. Only Gemini ran out.
- A response from Gemini 4 Hydrogen. It was added after the Gemini quota was gone.
- Applying the installer to a home directory that is in use. The tests apply it to temporary directories. On the source workstation only a dry run of an earlier installer was made: it reported the config values, the rules, the extension and the Paseo settings as already present, and would have added two instruction blocks.
- Windows and macOS.

Model names are the ones current in December 2026. When they change, change the three files together and run `bun test`: the tests fail when a role, a chain, a profile and the harness rules stop agreeing.

## For agents

[AGENTS.md](AGENTS.md) tells a coding agent how to install this for a user, adapt it to the subscriptions they have, and set up the optional parts.

## Credits and license

MIT, see [LICENSE](LICENSE). The two icons in [`paseo/plugins/omp-usage/icons/`](paseo/plugins/omp-usage/icons/) are copied from Paseo 0.18.2, which is Apache-2.0; its license is [next to them](paseo/plugins/omp-usage/icons/LICENSE.paseo.txt). The glyphs are OpenAI and Google marks, used here only to label the usage rows.

This repository is not affiliated with OMP, Paseo, Anthropic, OpenAI or Google.
