# omp-paseo-harness

[![test](https://github.com/mud-the-developer/omp-paseo-harness/actions/workflows/test.yml/badge.svg)](https://github.com/mud-the-developer/omp-paseo-harness/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Claude Opus 5.6 leads and builds, GPT-6.3 Astra is the first fallback, and Gemini Helium gets the first independent review.** You can start on another model, turn off Codex or leave Gemini out without editing two sets of configuration files.

This is a portable setup for [Oh My Pi (OMP)](https://omp.sh) and [Paseo](https://github.com/getpaseo/paseo). It installs routing rules and an optional Paseo configuration, not models or logins. The only runtime patch it ships is the optional model-limit patch for the Gemini adapter.

[한국어](README.ko.md)

| Task | OMP role | Paseo profile | First choice |
| --- | --- | --- | --- |
| Lead and plan | `default`, `plan` | `plan` | Opus 5.6 medium |
| Hard reasoning | `slow` | — | Opus 5.6 xhigh |
| Implementation | `task` | `build` | Opus 5.6 medium |
| Short lookups | `smol` | `quick` | Haiku 5.5 low |
| Plan check | `plan-review` agent | `plan-review` or `review` | Opus for GPT/Gemini plans, Helium xhigh for Claude |
| Independent diff review | `reviewer` or `reviewer-claude` | `review` | Helium xhigh for GPT/Claude authors; use a non-Gemini pin for Gemini |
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
| Gemini route | Helium reviews, Neon and Hydrogen fallbacks, the adapter settings, and a patch that gives the adapter's Gemini models their 512K context. | [Gemini route](docs/gemini-acp.md) |

The optional usage plugin, which shows each Codex login and the Antigravity quota in Paseo's usage list, now lives in its own repository: [paseo-omp-usage](https://github.com/mud-the-developer/paseo-omp-usage).

## Features

Every feature can be left out. The installer refuses a selection that leaves out a feature another one needs, and remembers the selection for later runs.

| Feature | Needs | What changes once it is installed |
| --- | --- | --- |
| `roles` | — | OMP's roles, fallback chains and per-call model list follow [`omp/config.yml`](omp/config.yml); Opus 5.6 medium becomes the default and the Advisor is off. |
| `review` | `roles` | Native reviews pin one eligible model by author family; four read-only reviewer agents, the review overlay and the Paseo review launcher are installed. |
| `harness-rules` | — | Each model family gets a short rule block in its system prompt. |
| `gemini` | `roles` | Reviews go to Helium xhigh first, Neon and Hydrogen join the chains, Carbon becomes the decision check. The adapter is registered with the harness patch in `~/.omp/plugins/package.json`; you run `bun install` with OMP closed. Without it, nothing routes to Gemini and `~/.omp/plugins` is not touched. |
| `workbench` | `review` | The `omp-paseo-workbench` skill for staged work, reviews and Paseo agents. |
| `instructions` | `workbench` | The approval and delegation block in `~/.omp/agent/AGENTS.md`. |
| `paseo-profiles` | `roles`, `review`, `harness-rules` | Paseo's `omp`, `omp-lead` and `omp-review` providers, six profiles (four without Gemini) and both model menus. |
| `paseo-skills` | — | Paseo's skill selection is set to four Paseo skills. |
| `ai-memory-off` | — | A registered ai-memory MCP server is switched off. |
| `extended-context` | — | `extendedContext: true`, which can cost more on per-token plans. |

```sh
bun scripts/install.mjs --without gemini                          # everything except the Gemini route
bun scripts/install.mjs --features roles,review,harness-rules     # routing, reviews and model rules only
bun scripts/install.mjs --without paseo-skills,ai-memory-off --apply
```

## What changes once it is installed

Read this before `--apply`. The install changes how your agents behave, not only which files exist.

- **Opus 5.6 medium becomes the default.** An explicit model choice still wins. The installer does not check your logins.
- **Most work draws on the Claude quota.** Astra takes over when Claude fails or reaches the reserve, or when you pick it. To spend more of a ChatGPT subscription, put Astra first in `slow`, `task`, `smol` and `prewalk` ([how](docs/routing.md#adapting-to-your-subscriptions)).
- **The automatic Advisor is off.** Carbon is not a substitute for review or for spent quota. It shares Gemini capacity with Helium and Neon.
- **Reviews run on Gemini Helium at xhigh.** Google recommends Helium as an executor and Neon or Carbon for review; the harness uses Helium xhigh because it spends less of the Antigravity quota than Neon high. To review on Neon instead, change `review` and `review_claude` in `omp/config.yml` and the Paseo check in the installer together. Without the `gemini` feature, Claude-authored diffs go to Astra and GPT-authored diffs to Opus. OMP 19.8 caps a subagent at its parent's effort, so the workbench raises a `medium` lead to the reviewer's level just before a native review and restores it afterwards ([routing](docs/routing.md)).
- **Your agents get an approval policy.** The instruction block lets an agent go ahead with commits, local installs and config edits that the request covers, and delegate without asking. It requires your approval for destructive actions, for exposing, copying or committing credentials, for API or compute charges outside a subscription, and for publishing outside the machine such as a push or a deploy. Read [`omp/instructions/AGENTS.md`](omp/instructions/AGENTS.md), and edit it first if your own rules differ.
- **Staged work gets two independent checks:** a plan review before editing and a final diff review. This applies to open design, multiple subsystems or material risk. Only the narrow mirroring exception in the skill can waive the plan check. For other work, the lead verifies directly and reviews only on request.
- **Paseo's skill selection is set to four skills.** The installer sets `agents.skills.selection` to `paseo`, `paseo-advisor`, `paseo-committee` and `paseo-handoff`, replacing a selection you already have; delete the `skills` key from `paseo/config.json` first to keep yours. This records the choice and copies no skill: you install them from the **Paseo skills** entry in the Paseo app's settings. A skill you deselect is removed only after you confirm it there, while the daemon keeps the files inside the skills it manages the same as the version it ships (*from source*). The `omp-paseo-workbench` skill installed here says how they combine with the delegation rule. See [Paseo's own skills](docs/paseo.md#paseos-own-skills).
- **Paseo tools depend on the provider.** `omp` does ordinary work, `omp-lead` can coordinate agents and `omp-review` receives no Paseo tools. The installer keeps additional tools you disabled. Gemini native tools are switched off so they cannot bypass OMP's tool lists. See [Paseo tools](docs/paseo.md#paseo-tools-switched-off-for-omp-agents).
- **An ai-memory server registered with OMP is switched off.** If `~/.omp/agent/mcp.json` has an `ai-memory` entry, the installer sets its `enabled` to `false`; without that entry it does nothing. [ai-memory](https://github.com/akitaonrails/ai-memory)'s skills call its CLI, and in one measurement the MCP registration added 11,251 characters to every request. The installer looks only at the entry, not at whether those skills or the CLI are installed: if the MCP server is your only way to reach ai-memory, set `enabled` to `true` in `omp/mcp.json` before you install, which keeps it on. This repository does not install ai-memory; [docs/ai-memory.md](docs/ai-memory.md) says how it was added through its own installer and which of its settings were changed.
- **Extended context is switched on.** OMP describes `extendedContext` as "Use larger context windows where supported; may incur premium pricing". If you pay per token, set it to `false` in `omp/config.yml` before you install. Deleting the line is not enough once it has been installed, because the merge keeps the value you already have.

## Install

Target: Linux, [Bun](https://bun.sh) 1.4.4, OMP 19.8.8–19.8.9, and optionally Paseo 0.22.1 and `omp-antigravity-acp-provider` 0.4.5. The supported range is in [`package.json`](package.json) under `harness.supported`: the installer reports a version outside it before writing anything, and `--apply` refuses while OMP or an installed Paseo is outside it. Set up the subscriptions you use in OMP. For Helium, Neon or Carbon, see the [optional Gemini adapter](docs/gemini-acp.md). The review launcher uses the installing Bun executable and requires `omp` on the daemon's `PATH`.

**Check Astra availability after signing in.** Run `omp models refresh`, then `omp models find gpt-6.3-astra`. If the Codex model is missing, add `--gpt off` to the preview and apply commands below. Without a Claude login, OMP may select another available model instead of Opus.

```sh
git clone https://github.com/mud-the-developer/omp-paseo-harness
cd omp-paseo-harness

bun scripts/install.mjs            # print the plan, write nothing
bun scripts/install.mjs --apply    # write, after backing up what was there
bun scripts/install.mjs --audit    # check managed values without writing
```

With the `gemini` feature, close OMP and install the patched adapter the installer registered:

```sh
bun install --cwd "$HOME/.omp/plugins" --ignore-scripts --omit=peer
```

Then restart OMP. OMP rewrites `config.yml` itself when you change a setting and the installer does not take OMP's lock, so do not run `--apply` while a session is in `/model` or `/login`. For Paseo, reload, then audit again; the audit asks the running daemon whether `omp`, `omp-lead` and `omp-review` are available:

```sh
paseo reload
bun scripts/install.mjs --audit
paseo plugin install https://github.com/mud-the-developer/paseo-omp-usage.git --ref b23bdb07071dcee78abc32961ee1bc11d4419e96  # optional
```

Use `--home <dir>` for a dry run in another home. `--only omp` leaves Paseo alone. `--only paseo` requires the current OMP policy and guards; install both parts first. Paseo runs a plugin without a sandbox; review its code before you install it.

### Updating

1. `git pull --ff-only`.
2. If you installed the usage plugin from this checkout's former `paseo/plugins/omp-usage` folder, which is gone, replace it first: `paseo plugin remove omp-usage`, then the install command above.
3. `bun scripts/install.mjs`: check the version warnings and bring OMP, Paseo and the adapter to the supported versions, then read the plan. The selection of the last `--apply` is reused. An install from before feature selection gets every feature, including the Gemini route: add `--without gemini` if you do not use it.
4. `bun scripts/install.mjs --apply`, then, if the plan changed `~/.omp/plugins`, the `bun install` command above with OMP closed.
5. Restart OMP and run `paseo reload`.
6. `bun scripts/install.mjs --audit`.

An update keeps keys the harness does not manage, your own profiles, disabled providers and tools, and text outside the marked block. It retires the exact values and profiles earlier versions installed and no longer ship. Leaving the Gemini route out removes the shipped `review` and `second-opinion` profiles; leaving any other feature out later does not delete what it installed before.

### What the installer changes

| Target | How |
| --- | --- |
| `~/.omp/agent/config.yml` | Managed keys win. Unlisted keys survive; lists are replaced. A rewrite loses comments. The Codex switch preserves other disabled providers. |
| `~/.omp/agent/mcp.json` | Only an existing `ai-memory` entry under `mcpServers` gets `enabled: false`, and every other key is carried over. Without the file or the entry, or when the entry is already off, nothing is written. |
| `~/.omp/agent/extensions/`, `agents/`, `review.yml`, `paseo-review.mjs` | Replace only the shipped extensions, four reviewer definitions, overlay and launcher. |
| `~/.omp/agent/antigravity-acp-provider/config.json` | `gemini` only: merge `runtimeSource: cli`, `permissions: follow` and `nativeTools: disabled`; other keys stay. |
| `~/.omp/plugins/package.json`, `~/.omp/plugins/patches/` | `gemini` only: copy the patch, then add the `omp-antigravity-acp-provider` 0.4.5 dependency and its `patchedDependencies` entry. Every other key and dependency stays. The registration of the harness patch for 0.4.4 is dropped. A different patch registered for the adapter is refused. The installer never runs `bun install`. |
| `~/.omp/agent/omp-paseo-harness.json` | The selected features, reused by later runs. |
| `~/.agents/model-harness.json`, `~/.agents/skills/omp-paseo-workbench/` | Replaced. |
| `~/.omp/agent/AGENTS.md` | A block between `<!-- BEGIN omp-paseo-harness -->` and `<!-- END … -->` is added, or replaced on a later run. Every byte outside the block is kept. The two marker lines are reserved: a file that mentions a marker anywhere else is refused. |
| `~/.paseo/config.json` | Skip a missing file. Resolve profiles and menus from OMP, merge by `id` and clear other defaults. A managed entry replaces that whole entry; duplicates collapse. Merge existing tool restrictions. |

Upgrading retires the exact old writable `routine-review` profile, reviewer override, former default menu entry and obsolete 6.2 settings. Custom variants survive. The installer also removes its marked block from `~/.omp/agent/APPEND_SYSTEM.md` and deletes that file only if nothing remains.

Files that existed are copied to `~/.omp/config-backups/omp-paseo-harness-<time>/` first, next to a `manifest.json` that lists every planned change and how to undo it. A target that its group or others can write is flagged in the plan. The installer does not install OMP, Paseo or any plugin, and does not log in anywhere. It reads and rewrites `~/.paseo/config.json`, which holds the daemon's password hash: the value is carried over, and the file and its backup keep the file's permission bits. `~/.omp/agent/mcp.json`, which can hold tokens for other servers, is read and, when the ai-memory entry changes, rewritten the same way. It reads no other credential store. The installer stops before writing if a target is a symbolic link, has a second hard link or is not valid UTF-8, or if the skill folder it installs or its `references` folder is a symbolic link or not a folder; for `mcp.json` those checks apply only when the entry has to change. There is no uninstall: restore the backup for the files that existed, and delete the files the installer created.

## Switching subscriptions

```sh
bun scripts/install.mjs --gpt off           # preview
bun scripts/install.mjs --gpt off --apply   # remove managed Codex routes and menu entries
bun scripts/install.mjs --gpt on --apply    # restore them when subscribed again
```

With Codex off, Astra disappears from both menus, the role lists and the fallback chains together. Later installs remember the choice. Neither switch touches account credentials. Do not combine `--gpt` with `--only`. Restart OMP and reload Paseo after applying.

Without Gemini, install with `--without gemini`: reviews of Claude work go to Astra and of GPT work to Opus, and the Paseo `review` and `second-opinion` profiles are left out. An explicit Helium, Neon or Carbon review cannot silently run on another model. See [other subscription combinations](docs/routing.md#adapting-to-your-subscriptions).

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

Checked for this version with OMP 19.8.8, Paseo 0.22.1 and Bun 1.4.4 in scratch homes, without logins: every feature alone with the features it needs, the full set and `--without gemini` applied and audited clean, the Gemini route after `bun install`; the test suite updated and audited an install by the previous published version, keeping local keys. The audit found the adapter that `bun install` produced identical to the launcher's pin. With OMP 19.8.6 and the patched 0.4.4 adapter, Helium had its 512,000-token limit, and the launcher accepted a Helium xhigh review and refused the unpatched 0.4.4. Not run for this version: that launcher check, a Paseo daemon on the result, so the provider check, and a live Helium reply.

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

MIT, see [LICENSE](LICENSE). The [ACP patch](omp/plugins/patches/omp-antigravity-acp-provider@0.4.5.patch) changes two files of [`omp-antigravity-acp-provider`](https://github.com/SenCha930511/omp-antigravity-acp-provider), which is MIT; its license is in [`third-party/`](third-party/LICENSE.antigravity-acp-provider.txt).

This repository is not affiliated with OMP, Paseo, Anthropic, OpenAI or Google.
