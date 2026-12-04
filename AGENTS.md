# Notes for coding agents

Humans start at [README.md](README.md). This file is for an agent that was asked to install, adapt or change this repository.

## What this is

Configuration for OMP and Paseo: roles, fallback chains and the Advisor in [`omp/config.yml`](omp/config.yml), per-model prompt rules in [`omp/model-harness.json`](omp/model-harness.json), global instructions in [`omp/instructions/`](omp/instructions/), a delegation skill in [`omp/skills/`](omp/skills/), and agent profiles in [`paseo/config.json`](paseo/config.json). [`scripts/install.mjs`](scripts/install.mjs) merges them into a home directory. The files under `omp/instructions/` and `omp/skills/` are what gets installed for the user's sessions; they are not instructions for you here.

## Installing for a user

1. Check the tools: `bun --version`, `omp --version`, and `paseo --version` if they use Paseo.
2. Find out which subscriptions are logged in without printing account emails:

   ```sh
   omp usage --json | jq -r '.reports[].provider' | sort -u    # needs jq
   ```

   Expect `anthropic`, `openai-codex` and `antigravity-acp-provider`. A missing one means [adapting](#adapting) first.
3. Run `bun scripts/install.mjs` and show the user the plan. Run it with `--apply` only when they asked for the install. It backs up every file it changes and prints where.
4. Tell the user to restart OMP. For Paseo, run `paseo reload` and `paseo plugin install <this checkout>/paseo/plugins/omp-usage`.
5. Verify: `paseo provider models omp` shows Fable 5.2 as the default, and a new OMP session, asked for it, can quote the harness heading for its model (`## Model Harness (Claude)`, `## GPT-6.2`, …) from the end of its system prompt.

To rehearse, install into a scratch directory with `--home <dir>`.

## Adapting

Edit the files in this checkout, run `bun test`, then install. Do not hand-edit a key or a marked block that this repository manages in the user's installed files; the next install would undo it. Keys the repository does not manage, such as `disabledProviders`, belong in the user's own file.

- A role is a comma list and OMP takes the first candidate whose provider is logged in. A missing subscription mostly needs no edit. [docs/routing.md](docs/routing.md#adapting-to-your-subscriptions) lists what does.
- Paseo profiles name one model each and are not skipped. Repoint a profile whose model the user cannot run.
- Every model a role, chain or profile names needs a fallback chain where a session can start on it, and a matching profile in `omp/model-harness.json`. `bun test` fails when one is missing.
- The lead's model appears in three places that must agree: `modelRoles.default`, its own key in `retry.fallbackChains`, and the default model in `paseo/config.json`.

## The Gemini route

Set it up only when the user asks for it. [docs/gemini-acp.md](docs/gemini-acp.md) has the steps. You can check `agy`, add the extension to the plugin manifest and merge the two config keys. The user runs the plugin install with OMP closed, does the login, and decides whether their account may be used this way: put that question to them and do not answer it yourself.

## Boundaries

- Do not read, copy or print credential stores: `~/.omp/agent/agent.db`, anything under `~/.gemini` or `~/.claude`. `~/.paseo/config.json` holds a password hash; change it through the installer or with `jq`, and never print it whole.
- Do not restart the Paseo daemon while agents are running unless the user says so. `paseo reload` applies profiles, providers and plugins.
- Keep the delegation rule in `AGENTS.md`, not Paseo's `daemon.appendSystemPrompt`. Paseo passes that value to OMP as `--append-system-prompt`, which replaces any global `APPEND_SYSTEM.md` the user has. This harness does not install that file. See [docs/paseo.md](docs/paseo.md#the-delegation-rule).
- Do not copy Paseo's bundled skills into a skills folder by hand. The installer records which four are selected; the user installs them from the Paseo app. See [docs/paseo.md](docs/paseo.md#paseos-own-skills).
- Do not install ai-memory or a Paseo plugin for the user unasked, and do not copy their generated files from another machine. [docs/ai-memory.md](docs/ai-memory.md) and [docs/paseo.md](docs/paseo.md#community-plugins-next-to-this-setup) describe how each is added through its own installer.
- Do not disable a provider, delete a login or remove a user's own profile as a side effect of installing.

## Changing this repository

- Run `bun test` after every change. It needs nothing but Bun.
- Keep the harness rules short, and put a rule there only when it answers a habit of one model family. Rules for every model belong in `omp/instructions/AGENTS.md`. Delegation steps belong in `omp/skills/omp-paseo-workbench/`; keep the instruction block naming that skill.
- In the docs, say what was run and what was only read in source. Sentences marked *from source* are the second kind.
- Keep machine-specific values out: host names, addresses, account names, absolute paths.
