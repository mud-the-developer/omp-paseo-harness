# Paseo: profiles, the delegation rule, Paseo's skills and the usage plugin

[README](../README.md) · [Routing](routing.md) · [Model harness](model-harness.md) · [Gemini route](gemini-acp.md)

[Paseo](https://github.com/getpaseo/paseo) starts the agent CLIs that are already installed, so an OMP agent in Paseo uses the OMP configuration and logins as they are. This page covers what [`paseo/config.json`](../paseo/config.json) adds and what was learned getting it to work on Paseo 0.18.2. Where Paseo 0.19.1 was checked as well, the page says so.

## What gets merged into `~/.paseo/config.json`

| Key | Value | Why |
| --- | --- | --- |
| `agents.providers.omp.enabled` | `true` | The OMP provider is off by default. |
| `agents.providers.omp.additionalModels` | Fable 5.2 as `isDefault`, thinking `medium` | An OMP agent created without a model started on the first model of the list, not on OMP's default role. `paseo provider models omp` reports `medium` as the default, but an agent created with `paseo run` and no thinking value still started at `high`, OMP's own default level. |
| `agents.providers.omp.paseoTools.disabledTools` | 22 tool IDs | Removes Paseo tools the lead does not need from new OMP agents. See [below](#paseo-tools-switched-off-for-omp-agents). |
| `agents.skills.selection` | `custom`: `paseo`, `paseo-advisor`, `paseo-committee`, `paseo-handoff` | Records which of Paseo's bundled skills this setup uses. It replaces a selection you have and copies no skill. See [Installing the skills](#installing-the-skills). |
| `daemon.mcp.injectIntoAgents` | `true` | Gives agents the Paseo tools (`list_profiles`, `create_agent`, …). Off by default. |
| `daemon.agentProfiles` | Six profiles | See below. |
| `pluginsEnabled` | `true` | Needed for the usage plugin. |

Paseo writes this file itself, so the installer merges into it and does not replace it. Run `paseo reload` afterwards. A reload applied provider and profile changes here. Whether `daemon.mcp.injectIntoAgents` takes effect without a daemon restart was not checked.

## Profiles

| Profile | Model | Thinking | Notes the lead reads |
| --- | --- | --- | --- |
| `plan` | `anthropic/claude-opus-5-5` | `max` | Planning, architecture, root-cause investigation, leading other agents |
| `build` | `openai-codex/gpt-6.2-astra` | `high` | Implementation and bounded edits from a clear brief |
| `review` | `antigravity-acp-provider/gemini-4-neon` | `xhigh` | The review stage of staged work |
| `routine-review` | `antigravity-acp-provider/gemini-4-neon` | `high` | A quick check of any code or behavior change before it is reported done |
| `second-opinion` | `openai-codex/gpt-6.2-astra` | `max` | A different family's view, or a stand-in when Claude quota is short |
| `quick` | `anthropic/claude-haiku-5-5` | `low` | Lookups, summaries, mechanical changes |

- **Paseo does not apply a profile by itself.** A profile is a named bundle an agent reads with `list_profiles`. When the user requests a Paseo agent or a handoff, the lead uses the profile the user names or chooses one by its `notes`. Automatic delegation does not use these profiles.
- **Every profile uses the `omp` provider.** A Paseo profile has no fallback of its own. Through OMP, a profile's model gets the [fallback chains](routing.md#fallback-chains). With the Gemini quota used up, an agent created from `routine-review` ran on Sol and one from `review` on Opus 5.5. The agent's record still says Neon; only `runtimeInfo.model` shows the switch.
- **No profile sets a mode.** An unattended agent cannot answer a permission prompt, so the skill sets a mode only when a profile names one.
- **Editing a profile does not change agents that already exist.**

## The delegation rule

The [global instructions](../omp/instructions/AGENTS.md) default to OMP's native subagents, even in a Paseo session. They tell the lead to read the [`omp-paseo-workbench` skill](../omp/skills/omp-paseo-workbench/SKILL.md) before work with an open design, several subsystems or material risk, before delegating, before starting or archiving a Paseo agent, and before reporting a code or behavior change done.

1. Lookups, questions and small low-risk edits stay with the lead. Whether to delegate, and to whom, follows OMP's own delegation guidance through the native `task` tool.
2. Before its first edit, the lead states whether the task is staged. Open design, several subsystems or material risk (data loss, persistence or file formats, security, concurrency, migrations) make it staged regardless of size. For staged work, the lead reads the skill and writes the plan: the user's acceptance criteria quoted unchanged, the scope (which callers, inputs and failures count) and the smallest design that meets them, without hardening the criteria do not ask for. Scope narrows only what the criteria leave open; a case the user's guarantee covers, however unlikely, and any change to existing behavior stay in scope. The lead builds it itself or in native `task` subagents as OMP's delegation guidance directs, and gets a read-only review. Concurrent writers get separate isolated checkouts; the lead owns integration and the final check.
3. Before reporting any code or behavior change done, including direct edits, the lead chooses a read-only reviewer by the writer's model family: `reviewer-claude` for GPT, `reviewer` for Claude, either for Gemini. The lead checks which model actually ran and reports same-family reviews as not independent. Documentation, comments, formatting and renames are exempt.
4. The reviewer gets the acceptance criteria verbatim, the scope, the settled decisions and earlier findings. It lists out-of-scope findings separately and flags exclusions that contradict the criteria. When a subagent built the change, in-scope findings go back to it, so the re-review stays on the other family. If a second round of fixes still brings new in-scope findings, the lead stops and reports them. The report keeps the reviewer's last verdict apart from defect resolution, listing each earlier finding as fixed with evidence or open. The change is done only when the last review of the final diff found no in-scope defect and every earlier in-scope finding is verified fixed.

**Paseo agents are on request only.** Choose a profile as above and prefix the brief with `WORKBENCH_WORKER` unless it is a handoff. Workers do only their slice and report back; they do not start agents or interview the user. Create the agent in the lead's workspace by default, and keep one writer per checkout. For another directory, reuse a matching workspace, including background workspaces. Create a workspace only when none matches or for concurrent writers; use a background workspace unless the user wants to watch. Never archive a workspace: archiving the last active workspace of a Paseo-owned worktree force-removes the worktree.

When the next step depends on a Paseo agent, end the turn with one line saying what is pending. The result arrives as a new message after the turn ends. The default **Collapse turns** view keeps only the last reply of a finished turn, so the pending line carries no partial results, and the global instructions ask for the full updated report whenever a turn is answered a second time, after a completion report or an Advisor note.

**Keep the rule in `AGENTS.md`, not `daemon.appendSystemPrompt`.** Paseo passes that value as OMP's `--append-system-prompt`, which replaces the global `APPEND_SYSTEM.md` if you have one. The harness does not install that file.

### Paseo tools switched off for OMP agents

The harness sets `agents.providers.omp.paseoTools.disabledTools` in `~/.paseo/config.json` to the 22 tool IDs below. It takes effect after `paseo reload`, without a daemon restart, and affects new agents only. The installer replaces a list you already have, so to keep any of these tools, remove them from `paseo/config.json` before you install.

One workstation measured first-request input tokens for a new Paseo OMP agent (Claude Haiku 5.5 at `low`, same folder). Groups were removed cumulatively; each reduction is from the previous row.

| Tools removed at this step | Tool IDs | Input tokens | Reduction |
| --- | --- | ---: | ---: |
| None (baseline) | — | 36,434 | — |
| Schedules and heartbeats | `create_schedule`, `inspect_schedule`, `pause_schedule`, `resume_schedule`, `update_schedule`, `delete_schedule`, `list_schedules`, `schedule_logs`, `run_schedule_once`, `create_heartbeat`, `delete_heartbeat` | 34,116 | −2,318 |
| Workspace scripts | `list_workspace_scripts`, `start_workspace_script`, `stop_workspace_script` | 33,663 | −453 |
| Change-request watches | `subscribe_change_request`, `unsubscribe_change_request` | 33,116 | −547 |
| Terminals | `list_terminals`, `create_terminal`, `kill_terminal`, `capture_terminal`, `send_terminal_keys` | 32,146 | −970 |
| Workspace archiving | `archive_workspace` | 31,988 | −158 |

The total reduction in this run was 4,446 input tokens (about 12%). The measurement kept tools for agent creation, prompting, status, activity, archiving and cancellation; profiles; providers and models; workspace creation, listing and updates; and permissions. OMP's own terminal tools and `isolated` worktrees cover terminals and checkout isolation, and the lead never archives workspaces.

## Paseo's own skills

Paseo bundles six skills, and the [`omp-paseo-workbench` skill](../omp/skills/omp-paseo-workbench/SKILL.md) says how they fit the delegation rule. Four of the six are about starting agents:

| Skill | What it does |
| --- | --- |
| `paseo` | The tool and CLI reference. The other three tell the agent to read it first. |
| `paseo-advisor` | One agent gives a second opinion. The lead keeps the work. |
| `paseo-committee` | Two high-reasoning agents, from different model families when possible, plan the same problem, and the lead brings them to one answer. |
| `paseo-handoff` | The task moves to a new agent with a full briefing. |

### Installing the skills

The installer here writes the selection of these four to `agents.skills.selection` and copies no skill. *From source:* the Paseo app's settings have a **Paseo skills** entry where you choose and install them. On the workstation this comes from, the request that entry sends to the daemon was sent from a script, because the screen was not at hand. The daemon copies the chosen skills to `~/.agents/skills`, `~/.claude/skills` and `~/.gemini/config/skills`, and stores the choice in `agents.skills.selection`. OMP reads `~/.agents/skills` by default: `omp skill list` showed each skill once. In the Paseo composer a skill is also a command, for example `/skill:paseo-committee <problem>`.

*From source, not run:* writing the selection into the configuration file does not install anything by itself. The daemon copies skills when it gets that request from the app, and at its start when at least one Paseo skill is already installed and the installed set differs from the selection. Removing a skill you no longer select waits for your confirmation in the app. Two things happen without that confirmation. Inside a skill it manages, the daemon overwrites files that differ from the version it ships and deletes files it shipped earlier that you have not edited, so keep your own changes out of those folders. And of a copy it once installed in the older location `~/.codex/skills`, it deletes the files you have not edited, and the folder once it is empty. On a machine with no Paseo skill installed, open the **Paseo skills** entry once and install from there.

Do not copy the skill folders by hand. *From source:* a daemon that finds the folders of some selected skills but not all treats the install as drifted and adds the rest on its next start.

### Where the skills and the delegation rule overlap

The [`omp-paseo-workbench` skill](../omp/skills/omp-paseo-workbench/SKILL.md) explains how the skills and the delegation rule fit together:

| Where they overlap | What the rule says |
| --- | --- |
| `paseo` describes how to start an agent. The rule says when, and from which profile. | `paseo` is the reference and the rule decides. A profile the user names wins. They agree on the mechanics: copy the profile, and end the turn when the next step depends on the result. |
| The skills ask for members "from different provider families". Every profile here has the provider `omp`. | The part of a profile's model before the first `/` is its family. |
| The rule starts a brief with `WORKBENCH_WORKER`. An advisor or committee prompt ends with a no-edits line. | Use both. |
| Advisor and committee agents need cleanup. | Archive them after reporting their result, unless the user asks to keep one. Never archive a handoff receiver or its workspace. |
| A hard planning problem might suit a committee. | The lead plans staged work itself by default; run a Paseo committee or advisor only when the user asks. |
| A handoff receiver has to lead. `WORKBENCH_WORKER` forbids starting agents and asking the user. | A handoff briefing carries no marker. The old lead stops working on the task, leaves its checkout to the receiver, and does not wait for, verify or archive the receiver or its workspace. |
| The `paseo` skill also documents the CLI, which works without the Paseo tools. | Without the tools, start Paseo agents through the CLI only when the user asks. |

### What a Fable 5.2 lead did with the skills

Each case below was one run, read from the agents' session files, while these rules were still in the global instructions:

- **Advisor.** Asked for "a second opinion from another model", the lead read the skill and the profiles, started one `[Advisor]` agent from `second-opinion` (Astra, `max`) with the marker and the no-edits line, ended its turn, then combined the advisor's verdict with its own and archived the agent.
- **Committee.** `/skill:paseo-committee <problem>` started two `[Committee]` agents with the same prompt, one from `plan` (Opus 5.5, `max`) and one from `second-opinion` (Astra, `max`). The lead ended its turn after starting them and again after the first answer. Both members named the same cause and the same fix, so the lead ran no round between them, archived both and reported one plan. No file was changed.
- **Handoff.** Asked to hand a task to the build profile, the lead started one `[Handoff]` agent from `build` with a briefing and no marker, turned its finish notification off, and did not wait for it or archive it. The receiver did the task.
- **Reading the old rule back.** Asked without tools how it would act, the lead described the previous defaults for planning and committee use. This was not a live run or a check of the current native-first rule.

### Costs and limits of the skills

Know these before you rely on the skills:

- **`paseo-advisor` is not the OMP Advisor.** The skill starts an agent the lead asks a question. The OMP Advisor reviews final answers by itself, and with the settings shipped here it reviews each advisor and committee member too, because each is a main OMP session. In the committee run its note made the lead correct one step of the plan.
- **A committee costs two high-reasoning agents.** On a twelve-line file one member answered in three minutes and the other in twelve.
- **Another skill may answer to "handoff".** If you have one that saves a session for later, say in your instructions which is which.
- **A Gemini lead cannot start the agents these skills need**, for the reason given above: it has no `create_agent`.
- *From source, not tried:* a name in OMP's `skills.manualSkills` leaves the skill list in the system prompt. It stays a `/skill:<name>` command while skill commands are on, which is the default, and the model can still read `skill://<name>` when it knows the name. The `omp-paseo-workbench` skill names all four, so this alone does not keep a skill for explicit use. A name in `skills.ignoredSkills` is left out altogether.

## One provider for authentication

Not part of the installer, and a matter of taste: on the workstation this comes from, `omp` is the only enabled Paseo provider, so every model login lives in OMP. To disable a provider you do not use, set `agents.providers.<name>.enabled` to `false` in `~/.paseo/config.json`, then:

```sh
paseo reload
paseo provider ls    # the provider is listed as Disabled
```

*From source:* an agent created with a provider that is now disabled cannot be reopened, and the app hides the usage cards of disabled providers while their built-in collectors keep running.

## Running the daemon as a service

The daemon passes its own environment to the agents it starts. Started from a terminal, it hands every agent the API keys in your shell profile, which makes pay-per-token models selectable. Started as a login shell from a service, it reads the system profile and your login files (`~/.zprofile`, `~/.profile` and the like) but not your interactive shell profile. Keep API keys out of the login files and out of anything they source:

```ini
[Service]
ExecStart=/usr/bin/zsh -lc 'export PATH=%h/.npm-global/bin:%h/.bun/bin:%h/.local/bin:$$PATH; exec paseo daemon run'
Restart=on-failure
```

Adjust the shell and the paths. The three directories are where `paseo`, `omp` and tools such as ai-memory were installed; `~/.local/bin` was added to this line later, and the daemon the checks on this page ran under got that directory from a login file. Writing a fixed `PATH` instead of starting a login shell hid tools such as `rust-analyzer` from the agents.

## Downloading files on an iPhone

iOS blocks downloads over plain `http://`, so the iPhone app's Files → Download works only through Paseo's relay or over TLS. The daemon itself has no TLS. On a Tailscale network, `tailscale serve` can put HTTPS with a Tailscale certificate in front of it, reachable from your tailnet only:

```sh
tailscale serve --bg --https=443 http://127.0.0.1:6767
tailscale serve --https=443 off                  # to remove it
```

Add the machine's MagicDNS name to `daemon.hostnames` in `~/.paseo/config.json`; the daemon answered 403 to a host name it did not list. In the app, choose **Add host → Direct connection**, enter the MagicDNS name, port `443` and the daemon password if you set one, and turn **Use SSL** on. Tailscale keeps the setting, not this repository.

Checked on Paseo 0.18.2: `https://<name>/api/health` answered 200 with a valid certificate, and `paseo --host wss://<name>:443 ls` reached the daemon and stopped at its password check. After moving to 0.19.1, the health check answered 200 again. A download on the phone was not checked.

## Usage plugin

[`paseo/plugins/omp-usage`](../paseo/plugins/omp-usage/) adds two sources to Paseo's usage list by running `omp usage --json`:

- **Codex (OMP)**: one row per Codex login. Paseo's own Codex source groups logins by ChatGPT account ID, so logins that share an account ID share a row, and it shows nothing for an OMP agent because it looks for `openai/` model IDs while OMP's start with `openai-codex/`.
- **Antigravity (OMP)**: the Gemini quota, which Paseo 0.18.2 does not list at all. Paseo 0.19.1's changelog adds Antigravity quota to the usage list; with Paseo's own `antigravity` provider switched off, `paseo usage --refresh` on 0.19.1 showed no Antigravity row besides this plugin's.

```sh
paseo reload                                   # after pluginsEnabled is set
paseo plugin install "$PWD/paseo/plugins/omp-usage"
paseo usage --refresh
```

- The daemon reads the plugin from this checkout and does not copy it. Reinstall after moving the repository, and run `paseo plugin reload omp-usage` after editing it.
- The plugin reads no credential file. OMP asks each vendor with its own logins.
- `omp usage` runs at most once a minute, and a failure is reused for a minute too, so values can be a minute old.
- The built-in `Codex` row repeats one of the `Codex (OMP)` rows and cannot be turned off from a plugin. *From source:* its card can be hidden in the app's usage menu; this was not tried.
- The Antigravity row has no account name, because `omp usage --json` reports no email for that login.
- The row icons are copies of the ones Paseo ships, under its [Apache-2.0 license](../paseo/plugins/omp-usage/icons/LICENSE.paseo.txt).

Checked with `paseo usage` and `paseo usage --agent`. On Paseo 0.19.1 the plugin loaded in a scratch home without logins; its rows were not checked there. Not checked: the app's screen, and behavior after a daemon restart. The tests cover the quota reshaping in `server/quota-windows.mjs`; `index.server.ts` needs the Paseo SDK and is not loaded by them.

## Community plugins next to this setup

Eight plugins from the [Paseo plugin registry](https://plugins.paseo.sh/index.json) were tried on Paseo 0.18.2 with every agent on the bundled `omp` provider (OMP 19.2.1). This repository does not install them. A plugin's server code runs unsandboxed as the daemon user and can read the OMP login store, so read the pinned source before you install one.

| Registry ID | What happened |
| --- | --- |
| `omercnet/omp` | Loads. It registers a second provider, `omp-plugin`, and keeps it hidden until it is configured; `paseo provider ls` did not change. Leave it off, because the profiles and the delegation rule assume the bundled provider. |
| `po-trottier/omp-roles` | Loads. `/switch @<role>` sent to an `omp` agent changed Paseo's model field for each of the ten roles. A role without a thinking level keeps the level the session had. |
| `panrafal/agents-history`, `opennavo/phone-notify` | Do not install as published. The 0.18.2 plugin compiler stops with `Could not resolve type dependency "@getpaseo/client"` on a type-only import. Taking the same types from `@getpaseo/plugin/server` fixes it ([the pull request for agents-history](https://github.com/panrafal/paseo-plugins/pull/16)); both then load from a patched local folder. |
| `moyf/sidechat` | Loads and answers, with four local patches. `/btw` promises an advice-only thread, but it looks for a session mode named like `plan` or `read`. The `omp` provider has `full`, `write` and `ask`, so the thread started in `full`, where tools run without asking; the patch passes `ask` for `omp`, where reads stay free and write and exec tools need approval. After a plugin reload, a first `/btw` sent before the panel was opened archived every saved thread; the patch loads saved threads first. A follow-up that stopped at an approval prompt left the request pending on a thread that stayed open; the patch denies it. The fourth patch adds two settings that name a Paseo agent profile for new `/btw` and `/side` threads. |
| `sm1ee/session-janitor` | Loads in preview. Its automatic cleanup deletes sessions for good and was left off. Deleting one agent by hand removed Paseo's record of it and left the OMP session file. |
| `geoqiao/math-renderer`, `tomgrin10/vitals` | Load. The vitals agent tool is attached only for the `claude` and `codex` providers, so `omp` agents do not get it. |

On Paseo 0.19.1 with OMP 19.4.3, all eight were installed again from the registry, unpatched, into a scratch home that held this repository's configuration. `panrafal/agents-history` and `opennavo/phone-notify` still stopped with the same `@getpaseo/client` error, and the other six loaded. The registry served `moyf/sidechat` at `e1ce602`, three commits behind its repository. On the source workstation, the patched agents-history and the four sidechat patches, carried onto sidechat's `7b1842f`, load on 0.19.1. The behavior in the table was not rerun on 0.19.1.

- No plugin registers a usage source, and the rows of `paseo usage` did not change.
- `opennavo/phone-notify` posts to Expo itself at every turn end, failure and permission request of a top-level agent. It does not check whether a client is in focus or the app's per-plugin mute, and Paseo's own push covers the same turns. A lead that delegates ends a turn when it starts an agent and again when the result arrives, so one staged task ends the lead's turn four times or more, and each end is a push. In one day the plugin sent 131 pushes and Paseo's own notifications 62; neither sent one for a sub-agent's turn. It was removed on the workstation this comes from.
- The settings screen of `omercnet/omp` runs `omp config set` and `omp update` when you press its buttons. That edits the `config.yml` this installer manages, and it replaces the OMP binary.
- *From source:* Paseo's composer prefers a plugin's slash command over a provider command of the same name. The `omp` provider lists `switch` but not `btw` or `fork`, so sidechat's commands hide nothing.
- A sidechat thread is one more session on the model Paseo recorded for the main session, started at the provider's default thinking level. The panel can pick another model for a tab, but the slash commands always follow the main session. With the profile settings from the local patch, a profile sets the provider, model and thinking level instead. With both settings on a Haiku `low` profile and the main session on another model, `/btw` and `/side` started on Haiku at `low`, a follow-up reused the thread, and an unknown profile id failed the question without creating an agent. A pinned `/side` thread on the main session's provider starts in the main session's mode; an idle one was replaced after the main session moved from `full` to `ask`. A question sent while the thread is running still joins that turn in its old mode, and a profile on another provider uses its own mode (*from source*).
- `/fork` passes no session mode, so the fork starts in the provider's default, `full`, whatever the main session uses. It hands over user and assistant text only.
- `omercnet/omp` can write a project's `.omp/config.yml` as well as the global one; a write to a throwaway project left the global `config.yml` untouched.
- The plugins add nothing to an `omp` agent's prompt. With all eight off and then on, the same one-turn prompt read the same number of tokens from the prompt cache and had the same system prompt digest and tool list. The only hooks that change a session-open request belong to `omercnet/omp` and `tomgrin10/vitals`, and both skip the bundled `omp` provider.
- A new sidechat thread or a fork pays for a fresh OMP session. On Haiku 5.5 with a short, cached main session, OMP's price estimate for a new `/btw`, `/side` or `/fork` was seven to eight times that of the same question asked in the main session. Most of the difference was cache writes: about 45,000 prompt tokens, 18,000 of them written to the cache. A follow-up in an open thread cost about the same as asking the main session, so reusing a thread is the saving. `/btw` and `/side` pass at most eight recent messages cut to 1,500 characters each, so they missed text at the end of longer answers that `/fork` saw.
- What a new session writes to the cache is the project's context and the first message. *From source:* OMP 19.2.1 marks its Anthropic cache breakpoints after the tool list, before the `<project-context>` part of the system prompt and on two messages. A project's instruction files, memory text and MCP instructions are therefore cached in one piece with the first user message. A top-level session opened with an identical first message read 15,042 more tokens from the cache; a different first message rewrites that piece. Sessions that another agent creates never match, because Paseo appends a tag with a fresh `message-id` to the prompt: sub-agents given the same prompt each wrote about 16,000 tokens. No OMP setting moves the breakpoint, so the levers are a shorter project context and a cheaper model for side threads.
- Thinking `high` added about 300 output tokens to a one-sentence side question. With the same prompt and the same injected context, three fresh Haiku sessions at `low` produced 274, 371 and 616 output tokens and three at `high` produced 568, 738 and 833. That difference is about 5% of the estimated cost of the cache write in the same session. Questions that need long reasoning were not measured.
- Each plugin runs in its own node process. The eight took 74 to 126 MB of proportional memory each, 754 MB together, and no measurable CPU when idle except `omercnet/omp` at 0.3% while the app was open.

Checked with `paseo plugin ls`, the plugin logs, each plugin's RPC and throwaway `omp` agents: `/btw`, `/side` and their follow-ups, approval prompts in a side thread, a plugin reload, a profile set for side threads, every role switch, ranked and regex history search, restoring an archived agent, the read-only calls of `omercnet/omp`, a push for a finished turn and for a permission request, and none with the plugin switched off. `/fork` was run by calling the plugin's registered handler, and from the app's composer by hand. The app's screens and phone delivery were checked by eye, except the two profile fields added to sidechat's settings. Not checked: the automatic cleanup, the buttons of `omercnet/omp` that change the global configuration, the binary or the logins, and behavior after a daemon restart.

### Plugin settings on the source workstation

This repository installs no plugin and writes no plugin setting. Install a plugin with `paseo plugin install <registry id>` after reading its source, and change its settings on its own screen in the Paseo app. *From source:* the daemon stores what that screen saves in `~/.paseo/plugin-settings/<plugin id>/`, one JSON file per group of settings with a schema `version` and the `values`. It does not tell a running plugin about a file edited by hand, so if you write the file directly, run `paseo plugin reload <plugin id>` afterwards, and do not write a file whose `version` differs from the one the plugin saves.

These are the settings that differ from each plugin's defaults on the workstation this comes from:

| Plugin | Setting on its screen | Value | Why |
| --- | --- | --- | --- |
| `moyf/sidechat` | Profile for /btw threads, Profile for /side threads | `quick` | A new side thread starts on Haiku at `low` instead of the main session's model. The two fields exist only with the fourth local patch in the table above. |
| `moyf/sidechat` | Auto-archive idle threads, Idle archive after (minutes) | On, `1` | A thread reads the main session's recent messages once, when it starts, and a follow-up in the same thread gets none (*from source*). Archiving an idle thread after a minute makes the next question start a new thread with the current context, at the price of a new session each time. Set on the day this was written; a thread being archived this way has not been observed yet. |
| `omercnet/omp` | Composer buttons | Memory off; MCP, Hub and Quota on | The Memory button shows OMP's own memory store, which that workstation does not use. |

`sm1ee/session-janitor` keeps its automatic cleanup off, which is its default. The other plugins run with their defaults.
