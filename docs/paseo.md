# Paseo: profiles, the delegation rule and the usage plugin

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

- **Paseo does not apply a profile by itself.** A profile is a named bundle an agent reads with `list_profiles`. The agent chooses one because the [global instructions](../omp/instructions/AGENTS.md) tell it to.
- **Every profile uses the `omp` provider.** A Paseo profile has no fallback of its own. Through OMP, a profile's model gets the [fallback chains](routing.md#fallback-chains). With the Gemini quota used up, an agent created from `routine-review` ran on Sol and one from `review` on Opus 5.5. The agent's record still says Neon; only `runtimeInfo.model` shows the switch.
- **The rule finds the routine reviewer by its notes.** It asks for "the profile whose notes mark it for routine review" and names no id. Delete or reword that profile's notes and routine review stops.
- **No profile sets a mode.** An unattended agent cannot answer a permission prompt, so the rule sets a mode only when a profile names one.
- **Editing a profile does not change agents that already exist.**

## The delegation rule

One paragraph in the global instructions does the routing. In short:

1. Lookups, questions and contained edits stay with the lead.
2. Work with an open design, several subsystems or material risk is split into plan, build and an independent read-only review, each a separate agent from the matching profile. The lead does a stage itself when it already runs that profile's model.
3. Any other code or behavior change, including one the lead made itself, is checked read-only by the routine-review profile before it is reported done. Documentation, comments, formatting and renames are exempt.
4. After handing work over, the lead ends its turn. A Paseo agent's result arrives as a new message after the turn ends.

The paragraph tells the lead to start each brief with `WORKBENCH_WORKER`. That is only a marker. The same instructions tell an agent that receives it to do its slice and report, and not to interview the user or start agents of its own. `worker` and `worker_strong` are agent names the paragraph uses when a project defines them; otherwise it falls back to OMP's `task`.

Lessons that shaped the wording:

- **Without point 4 the lead did not wait.** With an earlier version of the rule it started a planner and then implemented the task itself.
- **Do not put the rule in `daemon.appendSystemPrompt`.** Paseo passes that value to OMP as `--append-system-prompt`, and with that flag OMP 19.2.1 does not read the global `APPEND_SYSTEM.md`. Keep the rule in `AGENTS.md`.
- **A Gemini lead cannot follow it.** The ACP extension drops tools whose schema uses `propertyNames`, and `create_agent` is one of them. A lead that fell back to Neon keeps working but cannot start agents.
- **Subagents inside a Paseo-run session still follow `config.yml`.** A Haiku lead's default `task` subagent ran on Sol and its `reviewer` on Astra.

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
