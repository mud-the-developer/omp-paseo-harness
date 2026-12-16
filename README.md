# omp-paseo-harness

[![test](https://github.com/mud-the-developer/omp-paseo-harness/actions/workflows/test.yml/badge.svg)](https://github.com/mud-the-developer/omp-paseo-harness/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Claude Opus 5.5 leads, GPT-6.3 Astra builds, and Gemini 4 Neon gets the first independent review.** You can start on another model or turn off Codex without editing two sets of configuration files.

This is a portable setup for [Oh My Pi (OMP)](https://omp.sh) and [Paseo](https://github.com/getpaseo/paseo). It installs routing rules and an optional Paseo configuration, not models, logins or workstation-specific runtime patches.

[한국어](README.ko.md)

| Task | OMP role | Paseo profile | First choice |
| --- | --- | --- | --- |
| Lead and plan | `default`, `plan` | `plan` | Opus 5.5 medium |
| Hard reasoning | `slow` | — | Astra xhigh |
| Implementation | `task` | `build` | Astra medium |
| Short lookups | `smol` | `quick` | Astra low |
| Plan check | `plan-review` agent | `plan-review` or `review` | Opus for GPT/Gemini plans, Neon for Claude |
| Independent diff review | `reviewer` or `reviewer-claude` | `review` | Neon for GPT/Claude authors; use a non-Gemini pin for Gemini |
| Optional decision check | `decision-check` agent | `second-opinion` | Carbon high, once for a qualifying decision |

Automatic delegation stays in OMP. The lead starts a Paseo agent only on request. The [workbench skill](omp/skills/omp-paseo-workbench/SKILL.md) chooses reviewers by **who wrote the change**, not who led the task.

## What you get

| Piece | What it does | File |
| --- | --- | --- |
| Roles | The installer resolves the same role list into concrete Paseo models and thinking levels. | [`omp/config.yml`](omp/config.yml), [`omp/agents/`](omp/agents/) |
| Fallback | Ordinary sessions can switch subscriptions when a request fails or remaining quota reaches the 3% reserve. | [Routing](docs/routing.md) |
| Review | Native reviews pin one eligible model. The Paseo review launcher restricts tools and disables automatic model switches. | [`review-routing.ts`](omp/extensions/review-routing.ts), [`paseo-review.mjs`](omp/paseo-review.mjs) |
| Model harness | An OMP extension appends a short rule set to the system prompt, chosen by model family. | [`omp/model-harness.json`](omp/model-harness.json) |
| Instructions | The approval boundary, a short block that defaults to native delegation, and a skill for staged work, review and requested Paseo agents. | [`omp/instructions/`](omp/instructions/), [`omp/skills/`](omp/skills/) |
| Paseo profiles | Six profiles split between ordinary OMP, coordination and read-only review. | [`paseo/config.json`](paseo/config.json) |
| Usage plugin | Shows each Codex login and the Antigravity quota in Paseo's usage list. | [`paseo/plugins/omp-usage/`](paseo/plugins/omp-usage/) |

## What changes once it is installed

Read this before `--apply`. The install changes how your agents behave, not only which files exist.

- **Opus 5.5 medium becomes the default.** An explicit model choice still wins. The installer does not check your logins.
- **The automatic Advisor is off.** Carbon is not a substitute for review or for spent quota. It shares Gemini capacity with Neon.
- **Your agents get an approval policy.** The instruction block lets an agent go ahead with commits, local installs and config edits that the request covers, and delegate without asking. It requires your approval for destructive actions, for exposing, copying or committing credentials, for API or compute charges outside a subscription, and for publishing outside the machine such as a push or a deploy. Read [`omp/instructions/AGENTS.md`](omp/instructions/AGENTS.md), and edit it first if your own rules differ.
- **Staged work gets two independent checks:** a plan review before editing and a final diff review. This applies to open design, multiple subsystems or material risk. Only the narrow mirroring exception in the skill can waive the plan check. For other work, the lead verifies directly and reviews only on request.
- **Paseo's skill selection is set to four skills.** The installer sets `agents.skills.selection` to `paseo`, `paseo-advisor`, `paseo-committee` and `paseo-handoff`, replacing a selection you already have; delete the `skills` key from `paseo/config.json` first to keep yours. This records the choice and copies no skill: you install them from the **Paseo skills** entry in the Paseo app's settings. A skill you deselect is removed only after you confirm it there, while the daemon keeps the files inside the skills it manages the same as the version it ships (*from source*). The `omp-paseo-workbench` skill installed here says how they combine with the delegation rule. See [Paseo's own skills](docs/paseo.md#paseos-own-skills).
- **Paseo tools depend on the provider.** `omp` does ordinary work, `omp-lead` can coordinate agents and `omp-review` receives no Paseo tools. The installer keeps additional tools you disabled. Gemini native tools are switched off so they cannot bypass OMP's tool lists. See [Paseo tools](docs/paseo.md#paseo-tools-switched-off-for-omp-agents).
- **An ai-memory server registered with OMP is switched off.** If `~/.omp/agent/mcp.json` has an `ai-memory` entry, the installer sets its `enabled` to `false`; without that entry it does nothing. [ai-memory](https://github.com/akitaonrails/ai-memory)'s skills call its CLI, and in one measurement the MCP registration added 11,251 characters to every request. The installer looks only at the entry, not at whether those skills or the CLI are installed: if the MCP server is your only way to reach ai-memory, set `enabled` to `true` in `omp/mcp.json` before you install, which keeps it on. This repository does not install ai-memory; [docs/ai-memory.md](docs/ai-memory.md) says how it was added through its own installer and which of its settings were changed.
- **Extended context is switched on.** OMP describes `extendedContext` as "Use larger context windows where supported; may incur premium pricing". If you pay per token, set it to `false` in `omp/config.yml` before you install. Deleting the line is not enough once it has been installed, because the merge keeps the value you already have.

## Install

Target: Linux, [Bun](https://bun.sh) 1.4.4, OMP 19.4.8, and optionally Paseo 0.20.1. Set up the subscriptions you use in OMP. For Neon or Carbon, see the [optional Gemini adapter](docs/gemini-acp.md). The review launcher uses the installing Bun executable and requires `omp` on the daemon's `PATH`.

**Check Astra availability after signing in.** OMP 19.4.8's bundled catalog does not include `openai-codex/gpt-6.3-astra`. Run `omp models refresh`, then `omp models find gpt-6.3-astra`. If the Codex model is still missing, add `--gpt off` to the preview and apply commands below. Without a Claude login, OMP may select another available model instead of Opus.

```sh
git clone https://github.com/mud-the-developer/omp-paseo-harness
cd omp-paseo-harness

bun scripts/install.mjs            # print the plan, write nothing
bun scripts/install.mjs --apply    # write, after backing up what was there
bun scripts/install.mjs --audit    # check managed values without writing
```

Then restart OMP. OMP rewrites `config.yml` itself when you change a setting and the installer does not take OMP's lock, so do not run `--apply` while a session is in `/model` or `/login`. For Paseo:

```sh
paseo reload
paseo plugin install "$PWD/paseo/plugins/omp-usage"  # optional
```

Use `--home <dir>` for a dry run in another home. `--only omp` leaves Paseo alone. `--only paseo` requires the current OMP policy and guards; install both parts first. Paseo loads the optional usage plugin from this checkout, without a sandbox. Review its code and keep the checkout in place.

### What the installer changes

| Target | How |
| --- | --- |
| `~/.omp/agent/config.yml` | Managed keys win. Unlisted keys survive; lists are replaced. A rewrite loses comments. The Codex switch preserves other disabled providers. |
| `~/.omp/agent/mcp.json` | Only an existing `ai-memory` entry under `mcpServers` gets `enabled: false`, and every other key is carried over. Without the file or the entry, or when the entry is already off, nothing is written. |
| `~/.omp/agent/extensions/`, `agents/`, `review.yml`, `paseo-review.mjs` | Replace only the shipped extensions, four reviewer definitions, overlay and launcher. Merge `nativeTools: disabled` into `antigravity-acp-provider/config.json`. |
| `~/.agents/model-harness.json`, `~/.agents/skills/omp-paseo-workbench/` | Replaced. |
| `~/.omp/agent/AGENTS.md` | A block between `<!-- BEGIN omp-paseo-harness -->` and `<!-- END … -->` is added, or replaced on a later run. Every byte outside the block is kept. The two marker lines are reserved: a file that mentions a marker anywhere else is refused. |
| `~/.paseo/config.json` | Skip a missing file. Resolve profiles and menus from OMP, merge by `id` and clear other defaults. A managed entry replaces that whole entry; duplicates collapse. Merge existing tool restrictions. |

Upgrading retires the exact old writable `routine-review` profile, reviewer override, former default menu entry and obsolete 6.2 settings. Custom variants survive. The installer also removes its marked block from `~/.omp/agent/APPEND_SYSTEM.md` and deletes that file only if nothing remains.

Files that existed are copied to `~/.omp/config-backups/omp-paseo-harness-<time>/` first. The installer does not install OMP, Paseo or any plugin, and does not log in anywhere. It reads and rewrites `~/.paseo/config.json`, which holds the daemon's password hash: the value is carried over, and the file and its backup keep the file's permission bits. `~/.omp/agent/mcp.json`, which can hold tokens for other servers, is read and, when the ai-memory entry changes, rewritten the same way. It reads no other credential store. The installer stops before writing if a target is a symbolic link, has a second hard link or is not valid UTF-8, or if the skill folder it installs or its `references` folder is a symbolic link or not a folder; for `mcp.json` those checks apply only when the entry has to change. There is no uninstall: restore the backup for the files that existed, and delete the files the installer created.

## Switching subscriptions

```sh
bun scripts/install.mjs --gpt off           # preview
bun scripts/install.mjs --gpt off --apply   # remove managed Codex routes and menu entries
bun scripts/install.mjs --gpt on --apply    # restore them when subscribed again
```

With Codex off, Opus takes implementation and Haiku takes quick work. Both menus and the role lists change together. Later installs remember the choice. Neither switch touches account credentials. Do not combine `--gpt` with `--only`. Restart OMP and reload Paseo after applying.

Without Gemini, choose an independent native reviewer. An explicit Neon or Carbon review cannot silently run on another model. See [other subscription combinations](docs/routing.md#adapting-to-your-subscriptions).

## The rules each model gets

Global approvals live in [the instruction block](omp/instructions/AGENTS.md); the [model rules](omp/model-harness.json) only add family-specific guidance. Unchanged skill reads can refer to a prior full result on the same branch. A change, a summary or a raw read returns the full text. See [how this works](docs/model-harness.md).

## What was checked, and what was not

Run `bun test` for temporary-home installs, upgrades, role selection, review restrictions, and prompt handling. To check extension types, use `bun install --ignore-scripts` and `bun run typecheck`. These tests do not spend a subscription or verify live accounts.

The following observations are **historical**, not a claim about the current routes. They used an earlier policy on Linux with OMP 19.2.1, Paseo 0.18.2 and Bun 1.4.4:

- With the Gemini quota used up, an agent created from `routine-review` did its work on Sol and one from `review` on Opus 5.5.
- A fake provider that answers 429 was walked through three failing models; the fourth answered.
- The old Advisor returned a `blocker` on a partial fix. It is no longer enabled by default.
- A lead given a one-sentence README edit made it directly. Given a data-corruption bug, it read the profiles, started a `plan` agent, ended its turn, built from the plan, started a review agent, and archived both. The lead was Astra at the time, with Paseo profile agents; the Fable lead's staged run with native subagents is in the next items.
- With Paseo's skills installed, a Fable lead ran an advisor, a committee and a handoff the way the instructions described at the time. [docs/paseo.md](docs/paseo.md#paseos-own-skills) has what each run did. The delegation steps have since moved into the `omp-paseo-workbench` skill; one routine-review run with it went as described, and those three have not been run again.
- After delegation moved to native subagents, a Fable lead ran the checks below. A bug fix it handed to a `task` subagent was made on Sol and reviewed by `reviewer-claude` on Opus 5.5; the lead checked the model that ran and that the worker kept the brief's limits. A "review only" request ended without edits or commits. Asked to start a Paseo agent, the lead used the `quick` profile with a `WORKBENCH_WORKER` brief, verified the result and archived the agent; for a folder outside its workspace it created a background workspace and left it. In a staged task (crash-safe saving for a small store), the lead built it itself in the first five runs, one without review and four with review by `reviewer` (Astra) under two successive rule wordings. Once the rules made it state "staged or not" before its first edit, two runs out of two planned, had Sol build, had `reviewer-claude` (Opus 5.5) review Sol's code and `reviewer` (Astra) review the lead's own fixes. That shows the routing, not accepted code: one run's last review found no defect, the other's still returned "incorrect", including a zero-byte store after a kill on first save. With scoped plans and reviews, two more runs got a "no in-scope defect" verdict after two reviews, but rerunning the earlier counterexamples showed one could still leave that zero-byte store when its random temp name was forced, and both replaced a symlinked store with a regular file. With the skill keeping the user's criteria as written, two further runs reported the verdict apart from verified fixes, and one stopped after its second fix round to ask the user; by keeping writes through symlinks, both brought back two of the first run's counterexamples on `/proc/self/fd` paths. In both, the lead sent in-scope findings back to the Sol builder and the re-reviews stayed on Opus 5.5. The rules then stopped requiring a separate builder and left that choice to OMP's own delegation guidance. In two runs after that, the lead stated the task was staged, built it itself and had it reviewed by `reviewer` (Astra); one stopped after its second fix round, the other fixed some findings after one review without a re-review, and both reported the open findings to the user instead of calling the work done. With the final wording and a request that a `task` subagent write the code, the lead had Sol build, sent each round of review findings back to that builder, had `reviewer-claude` (Opus 5.5) re-review twice, and stopped after the second fix round with one finding open. With the path scope written into the request (writes through symlinks kept, `/proc` and similarly contrived paths excluded, a backup that resolves to the store refused), the reviewer no longer counted the contrived paths as findings: the lead built it itself and stopped after the second fix round with two findings open. Separate checks on that result passed: a kill at serialization, at `fsync` or at the rename left the old store whole, a symlinked store was written through, and the aliased backup was refused. A small behavior change stayed direct and was reviewed by `reviewer`.

Rechecked with OMP 19.4.3 and Paseo 0.19.1: the installer was applied to a scratch home, a 0.19.1 daemon started on the result found the `omp` provider available and listed Fable 5.2 with `medium` as its default thinking level, and the usage plugin loaded in that daemon. The community plugin and Gemini rechecks are in [docs/paseo.md](docs/paseo.md#community-plugins-next-to-this-setup) and [docs/gemini-acp.md](docs/gemini-acp.md).

Not checked:

- The effect of most harness rules. A [small comparison](docs/model-harness.md#why-these-rules) tested only Astra's instruction to announce a change of method or scope. Automated tests check which block is injected.
- Running out of Claude or Codex quota for real. Only Gemini ran out.
- A response from Gemini 4 Hydrogen. It was added after the Gemini quota was gone.
- Applying the installer to a home directory that is in use. The tests apply it to temporary directories. On the source workstation only a dry run of an earlier installer was made: it reported the config values, the rules, the extension and the Paseo settings as already present, and would have added two instruction blocks.
- Windows and macOS.

Model names change. Keep the [roles](omp/config.yml), [menus and pins](paseo/config.json) and [family rules](omp/model-harness.json) aligned, and rerun `bun test` after an edit.

## For agents

[AGENTS.md](AGENTS.md) tells a coding agent how to install this for a user, adapt it to the subscriptions they have, and set up the optional parts.

## Credits and license

MIT, see [LICENSE](LICENSE). The two icons in [`paseo/plugins/omp-usage/icons/`](paseo/plugins/omp-usage/icons/) are copied from Paseo 0.18.2, which is Apache-2.0; its license is [next to them](paseo/plugins/omp-usage/icons/LICENSE.paseo.txt). The glyphs are OpenAI and Google marks, used here only to label the usage rows.

This repository is not affiliated with OMP, Paseo, Anthropic, OpenAI or Google.
