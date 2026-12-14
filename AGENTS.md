# Notes for coding agents

Humans start at [README.md](README.md). This file is for an agent that was asked to install, adapt or change this repository.

## What this is

[`omp/config.yml`](omp/config.yml) sets roles and fallback chains. The [installer](scripts/install.mjs) derives [Paseo profiles](paseo/config.json) and both launch menus from those roles. Review restrictions live in [`omp/extensions/`](omp/extensions/) and [`omp/paseo-review.mjs`](omp/paseo-review.mjs). The rules under `omp/instructions/` and `omp/skills/` are for installed sessions, not instructions for you here.

## Installing for a user

1. Target Bun 1.4.4, OMP 19.4.8 and, if used, Paseo 0.20.1 on Linux. The isolated review launcher uses the Bun executable from installation and needs `omp` on the daemon's path.
2. Find out which subscriptions are logged in without printing account emails:

   ```sh
   omp usage --json | jq -r '.reports[].provider' | sort -u    # needs jq
   ```

   Expect `anthropic`, `openai-codex` and `antigravity-acp-provider`. A missing one means [adapting](#adapting) first.
3. Run `bun scripts/install.mjs` and show the user the plan. Run it with `--apply` only when they asked for the install. It backs up every file it changes and prints where.
4. Run `bun scripts/install.mjs --audit`. Tell the user to restart OMP. For Paseo, run `paseo reload`. Install the usage plugin only if requested.
5. Verify that `paseo provider models omp` offers Opus 5.5 medium by default. Check the actual model of a new session, not just a profile name. Do not use a paid model call just to check the configuration.

To rehearse, install into a scratch directory with `--home <dir>`.

## Adapting

Edit the sources here, run `bun test`, then install. An ordinary install preserves the Codex switch. Use `--gpt off` or `--gpt on` only on request; never combine it with `--only`. `--only paseo` needs current OMP settings and review guards.

- See [subscription routing](docs/routing.md#adapting-to-your-subscriptions). A native role lists candidates, but the installer projects one model and thinking level per Paseo profile. It does not inspect logins.
- A pinned review must not silently change model families. Keep the read-only launcher, its file hashes, the review overlay, and the two extensions in sync. Resolve `@role` bindings in the installer, not the daemon.
- A new lead needs a matching menu entry, fallback chain and prompt profile. Carbon is for a single decision, not fallback.

## The Gemini route

Set it up only on request. [docs/gemini-acp.md](docs/gemini-acp.md) has the steps. The harness turns off native tools; it does not install the adapter or log in. The user decides whether their account permits this use and completes login.

## Boundaries

- Do not read, copy or print credential stores: `~/.omp/agent/agent.db`, anything under `~/.gemini` or `~/.claude`. `~/.paseo/config.json` holds a password hash; change it through the installer or with `jq`, and never print it whole.
- Do not restart the Paseo daemon while agents are running unless the user says so. `paseo reload` applies profiles, providers and plugins.
- Keep the delegation rule in `AGENTS.md`, not Paseo's `daemon.appendSystemPrompt`. Paseo passes that value to OMP as `--append-system-prompt`, which replaces any global `APPEND_SYSTEM.md` the user has. This harness does not install that file. See [docs/paseo.md](docs/paseo.md#the-delegation-rule).
- Do not copy Paseo's bundled skills into a skills folder by hand. The installer records which four are selected; the user installs them from the Paseo app. See [docs/paseo.md](docs/paseo.md#paseos-own-skills).
- Do not install ai-memory or a Paseo plugin for the user unasked, and do not copy their generated files from another machine. [docs/ai-memory.md](docs/ai-memory.md) and [docs/paseo.md](docs/paseo.md#community-plugins-next-to-this-setup) describe how each is added through its own installer.
- Do not switch off a subscription without a request. Never delete a login or remove a user's own profile as a side effect of installing.

## Changing this repository

- Run `bun test` after changes. For extension types, run `bun install --ignore-scripts` and `bun run typecheck`; these development dependencies are not needed to install the harness.
- Keep the harness rules short, and put a rule there only when it answers a habit of one model family. Rules for every model belong in `omp/instructions/AGENTS.md`. Delegation steps belong in `omp/skills/omp-paseo-workbench/`; keep the instruction block naming that skill.
- In the docs, say what was run and what was only read in source. Sentences marked *from source* are the second kind.
- Keep machine-specific values out: host names, addresses, account names, absolute paths.
