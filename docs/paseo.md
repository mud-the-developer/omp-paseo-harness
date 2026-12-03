# Paseo: profiles, the delegation rule, Paseo's skills and the usage plugin

[README](../README.md) · [Routing](routing.md) · [Model harness](model-harness.md) · [Gemini route](gemini-acp.md)

[Paseo](https://github.com/getpaseo/paseo) starts the agent CLIs that are already installed, so an OMP agent in Paseo uses the OMP configuration and logins as they are. This page covers what [`paseo/config.json`](../paseo/config.json) adds and what was learned getting it to work on Paseo 0.18.2.

## What gets merged into `~/.paseo/config.json`

| Key | Value | Why |
| --- | --- | --- |
| `agents.providers.omp.enabled` | `true` | The OMP provider is off by default. |
| `agents.providers.omp.additionalModels` | Fable 5.2 as `isDefault`, thinking `medium` | An OMP agent created without a model started on the first model of the list, not on OMP's default role. `paseo provider models omp` reports `medium` as the default, but an agent created with `paseo run` and no thinking value still started at `high`, OMP's own default level. |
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

- **Paseo does not apply a profile by itself.** A profile is a named bundle an agent reads with `list_profiles`. The agent chooses one because the [global instructions](../omp/instructions/AGENTS.md) and the [`omp-paseo-workbench` skill](../omp/skills/omp-paseo-workbench/SKILL.md) tell it to.
- **Every profile uses the `omp` provider.** A Paseo profile has no fallback of its own. Through OMP, a profile's model gets the [fallback chains](routing.md#fallback-chains). With the Gemini quota used up, an agent created from `routine-review` ran on Sol and one from `review` on Opus 5.5. The agent's record still says Neon; only `runtimeInfo.model` shows the switch.
- **The rule finds the routine reviewer by its notes.** It asks for "the profile whose notes mark it for routine review" and names no id. Delete or reword that profile's notes and routine review stops.
- **No profile sets a mode.** An unattended agent cannot answer a permission prompt, so the skill sets a mode only when a profile names one.
- **Editing a profile does not change agents that already exist.**

## The delegation rule

Two short paragraphs in the [global instructions](../omp/instructions/AGENTS.md) say when a lead starts Paseo agents and what it must never skip, and send it to the [`omp-paseo-workbench` skill](../omp/skills/omp-paseo-workbench/SKILL.md) before it creates, prompts or archives a Paseo agent or workspace. The skill says how. In short:

1. Lookups, questions and contained edits stay with the lead.
2. Work with an open design, several subsystems or material risk is split into plan, build and an independent read-only review, each a separate agent from the matching profile. The lead does a stage itself when it already runs that profile's model.
3. Any other code or behavior change, including one the lead made itself, is checked read-only by the routine-review profile before it is reported done. Documentation, comments, formatting and renames are exempt.
4. When the next step depends on a Paseo agent, the lead ends its turn. The agent's result arrives as a new message after the turn ends.
5. A Paseo agent is created in the lead's workspace, a sole builder included. For another directory the lead reuses the workspace that exists for it. It creates a workspace only when there is none or for concurrent writers, who get a worktree each, and creates it as a background workspace unless the user wants to watch it. It never archives a workspace; it names each one it created in its report.

The global instructions hold the triggers in points 2 and 3 (not the do-it-yourself exception), the wait in point 4, one writer per checkout, the worker marker, never archiving a workspace and the rule for a session without the Paseo tools; the skill holds the rest. Both tell the lead to start each brief with `WORKBENCH_WORKER`; a handoff briefing is the exception, as described below. That is only a marker. The global instructions tell an agent that receives it to do its slice and report, and not to interview the user or start agents of its own.

Lessons that shaped the wording:

- **Without point 4 the lead did not wait.** With an earlier version of the rule it started a planner and then implemented the task itself.
- **Do not put the rule in `daemon.appendSystemPrompt`.** Paseo passes that value to OMP as `--append-system-prompt`, and with that flag OMP 19.2.1 does not read the global `APPEND_SYSTEM.md`. Keep the rule in `AGENTS.md`.
- **A Gemini lead cannot follow it.** The ACP extension drops tools whose schema uses `propertyNames`, and `create_agent` is one of them. A lead that fell back to Neon keeps working but cannot start agents.
- **Paseo's chat can fold the report.** *From source:* in the default **Collapse turns** view, the Paseo 0.18.2 web UI folds the earlier assistant replies and tool calls of a finished turn under a summary row and keeps the last reply. In one recorded turn, the report and both follow-up replies shared a turn ID, one after an OMP Advisor note and one after a todo reminder, so the code would fold the report. The instructions therefore tell the lead to write one line when it ends a turn to wait, to write one completion report after the work, checks and reviews, and to give the full updated report if it replies again in that turn. With `reviewMode: agent-end` the OMP Advisor reviews after the final answer, so a note from it comes after the report. **Collapse tool calls** under **Settings → General** turns the turn-level fold off. *Not checked:* the screen, and a run with this paragraph in place.
- **Subagents inside a Paseo-run session still follow `config.yml`.** A Haiku lead's default `task` subagent ran on Sol and its `reviewer` on Astra.
- **The earlier wording filled the sidebar with workspaces.** It only said to give parallel writers their own worktree workspace, and leads created one for a single builder as well. Over four days, 26 of 157 Paseo sub-agents ran outside their lead's workspace: builders in per-task worktree workspaces, the planners and reviewers placed beside them, and agents sent to another repository. A workspace created with `background: true` ran its agent and stayed out of the default `paseo workspace ls` and `paseo agent ls`; both commands have a `--background` flag. *From source:* the sidebar hides it unless **Display preferences → Show background** is on. Archiving the last active workspace of a worktree that Paseo owns can force-remove the worktree, ignored files included, so the rule leaves archiving to the user: hidden worktree workspaces stay until you archive them. Two leads given a staged task under earlier revisions of this wording each created the builder and the reviewer in their own workspace and created no workspace. *Not checked:* the screen, the final wording on visibility and archiving, a run with concurrent writers, and a run in another directory.
- **The steps live in a skill because every agent pays for the global instructions.** Each planner, builder and reviewer that Paseo starts reads them, and only a lead uses the steps. The three paragraphs took 3,523 characters; the two paragraphs that replace them take 1,258, and a lead that delegates also reads the skill's 4,269. *From source:* OMP 19.2.1 lists a skill in the system prompt only as a hint of at most 12 words that its `smol` model writes from the description, so the global instructions name the skill and say when to read it. One Fable lead given a small bug fix after the split read the skill before `create_agent`, copied the routine-review profile with no mode and no `workspaceId`, started the brief with `WORKBENCH_WORKER`, wrote one line and ended its turn, then archived the reviewer and wrote one report. *Not checked:* a staged run, a run that needs a workspace, and the overlaps with Paseo's own skills since the split.

## Paseo's own skills

Paseo bundles six skills, and the [`omp-paseo-workbench` skill](../omp/skills/omp-paseo-workbench/SKILL.md) says how they fit the delegation rule. Four of the six are about starting agents:

| Skill | What it does |
| --- | --- |
| `paseo` | The tool and CLI reference. The other three tell the agent to read it first. |
| `paseo-advisor` | One agent gives a second opinion. The lead keeps the work. |
| `paseo-committee` | Two high-reasoning agents, from different model families when possible, plan the same problem, and the lead brings them to one answer. |
| `paseo-handoff` | The task moves to a new agent with a full briefing. |

### Installing the skills

The installer here does not install them. *From source:* the Paseo app's settings have a **Paseo skills** entry where you choose them. On the workstation this comes from, the request that entry sends to the daemon was sent from a script, because the screen was not at hand. The daemon copies the chosen skills to `~/.agents/skills`, `~/.claude/skills` and `~/.gemini/config/skills`, and stores the choice in `agents.skills.selection`. OMP reads `~/.agents/skills` by default: `omp skill list` showed each skill once. In the Paseo composer a skill is also a command, for example `/skill:paseo-committee <problem>`.

Do not copy the skill folders by hand. *From source:* with the default selection, which is all skills, a daemon that finds the folders of some bundled skills but not all treats the install as drifted and adds the rest on its next start.

### Where the skills and the delegation rule overlap

The skills and the delegation rule overlap in seven places. The [`omp-paseo-workbench` skill](../omp/skills/omp-paseo-workbench/SKILL.md) settles the first six; the global instructions state the last, because a session without the Paseo tools is not sent to the skill:

| Where they overlap | What the rule says |
| --- | --- |
| `paseo` describes how to start an agent. The rule says when, and from which profile. | `paseo` is the reference and the rule decides. A profile the user names wins. They agree on the mechanics: copy the profile, and end the turn when the next step depends on the result. |
| The skills ask for members "from different provider families". Every profile here has the provider `omp`. | The part of a profile's model before the first `/` is its family. |
| The rule starts a brief with `WORKBENCH_WORKER`. An advisor or committee prompt ends with a no-edits line. | Use both. |
| The rule archives every agent the lead created. | Archive advisors and committee members after reporting their result, unless the user asks to keep one. Never archive a handoff receiver or its workspace. |
| A hard planning problem fits the plan stage and a committee alike. | The plan stage is one agent. A committee stands in for it only when the user asks for one or after two failed attempts at the same problem. |
| A handoff receiver has to lead. `WORKBENCH_WORKER` forbids starting agents and asking the user. | A handoff briefing carries no marker. The old lead stops working on the task, leaves its checkout to the receiver, and does not wait for, verify or archive the receiver or its workspace. |
| The `paseo` skill also documents the CLI, which works without the Paseo tools. | Without the tools, start Paseo agents through the CLI only when the user asks. |

### What a Fable 5.2 lead did with the skills

Each case below was one run, read from the agents' session files, while these rules were still in the global instructions:

- **Advisor.** Asked for "a second opinion from another model", the lead read the skill and the profiles, started one `[Advisor]` agent from `second-opinion` (Astra, `max`) with the marker and the no-edits line, ended its turn, then combined the advisor's verdict with its own and archived the agent.
- **Committee.** `/skill:paseo-committee <problem>` started two `[Committee]` agents with the same prompt, one from `plan` (Opus 5.5, `max`) and one from `second-opinion` (Astra, `max`). The lead ended its turn after starting them and again after the first answer. Both members named the same cause and the same fix, so the lead ran no round between them, archived both and reported one plan. No file was changed.
- **Handoff.** Asked to hand a task to the build profile, the lead started one `[Handoff]` agent from `build` with a briefing and no marker, turned its finish notification off, and did not wait for it or archive it. The receiver did the task.
- **Reading the rule back.** Asked without tools how it would act, the lead chose one plan agent for a large new feature, a committee after two failed fixes, and native subagents instead of Paseo agents in a session without the Paseo tools. This shows how the lead reads the paragraph, not what it does.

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
ExecStart=/usr/bin/zsh -lc 'export PATH=%h/.npm-global/bin:%h/.bun/bin:$$PATH; exec paseo daemon run'
Restart=on-failure
```

Adjust the shell and the paths. Writing a fixed `PATH` instead of starting a login shell hid tools such as `rust-analyzer` from the agents.

## Usage plugin

[`paseo/plugins/omp-usage`](../paseo/plugins/omp-usage/) adds two sources to Paseo's usage list by running `omp usage --json`:

- **Codex (OMP)**: one row per Codex login. Paseo's own Codex source groups logins by ChatGPT account ID, so logins that share an account ID share a row, and it shows nothing for an OMP agent because it looks for `openai/` model IDs while OMP's start with `openai-codex/`.
- **Antigravity (OMP)**: the Gemini quota, which Paseo 0.18.2 does not list at all.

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

Checked with `paseo usage` and `paseo usage --agent`. Not checked: the app's screen, and behavior after a daemon restart. The tests cover the quota reshaping in `server/quota-windows.mjs`; `index.server.ts` needs the Paseo SDK and is not loaded by them.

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
