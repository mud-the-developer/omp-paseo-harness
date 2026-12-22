# Notes for coding agents

Humans start at [README.md](README.md). This file is for an agent that was asked to install, update, adapt or change this repository.

## What this is

[`omp/config.yml`](omp/config.yml) sets roles and fallback chains. The [installer](scripts/install.mjs) derives [Paseo profiles](paseo/config.json) and both launch menus from those roles. Review restrictions live in [`omp/extensions/`](omp/extensions/) and [`omp/paseo-review.mjs`](omp/paseo-review.mjs). The rules under `omp/instructions/` and `omp/skills/` are for installed sessions, not instructions for you here.

## Installing for a user

1. **Versions.** The supported versions are in [`package.json`](package.json) under `harness.supported`: Bun 1.4.4, OMP 19.8.8–19.8.9, Paseo 0.22.1 (if used) and `omp-antigravity-acp-provider` 0.4.5 (Gemini route only), on Linux. The installer reads `omp --version`, `paseo --version` and the installed adapter before it writes anything. When the user asked for the install and OMP or Paseo is missing or outside that range, install the pinned version with the command the installer prints, then run the preview again. Say so before replacing an installed version, and never downgrade without saying so. `--apply` refuses while OMP or an installed Paseo is outside the range. The adapter is pinned by the installer itself (step 6), so a different adapter version only produces a warning. The isolated review launcher uses the Bun executable from installation and needs `omp` on the daemon's path.
2. **Subscriptions.** Find out which are logged in without printing account emails:

   ```sh
   omp usage --json | jq -r '.reports[].provider' | sort -u    # needs jq
   ```

   Expect `anthropic`, `openai-codex` and `antigravity-acp-provider`. A missing one means [adapting](#adapting) first.
3. **Features.** Show the user the feature table in [README.md](README.md#features) with its one-line behaviour change for each feature, and ask which to install. The default is all of them. Recommend `--without gemini` when the user has no Antigravity login or has not decided that their account permits this use (see [the Gemini route](#the-gemini-route)). The usage plugin and ai-memory itself are not features: install them only on request.
4. **Preview.** Run `bun scripts/install.mjs` with the chosen selection, for example `--without gemini` or `--features roles,review,harness-rules`, and show the user the plan and any warning. The installer refuses a selection that leaves out a feature another one needs.
5. **Apply** only when they asked for the install: the same command with `--apply`. It backs up every file it changes, writes a recovery `manifest.json` next to the backups and prints where. It remembers the selection in `~/.omp/agent/omp-paseo-harness.json`; later runs reuse it unless `--features` or `--without` is given.
6. **Gemini route only.** The installer registered the adapter and its patch in `~/.omp/plugins/package.json`. The user closes OMP and runs the printed command; an agent running inside OMP cannot do this step:

   ```sh
   bun install --cwd "$HOME/.omp/plugins" --ignore-scripts --omit=peer
   ```

7. Tell the user to restart OMP. For Paseo, run `paseo reload`.
8. Run `bun scripts/install.mjs --audit`. It checks only the installed selection, the patched adapter for the Gemini route, and asks a running Paseo daemon whether `omp`, `omp-lead` and `omp-review` are available.
9. Verify that `paseo provider models omp` offers Opus 5.6 medium by default. Check the actual model of a new session, not just a profile name. Do not use a paid model call just to check the configuration.

To rehearse, install into a scratch directory with `--home <dir>`.

## Updating an existing install

1. `git pull --ff-only` in the checkout.
2. Run the preview. It prints the version check first; align OMP, Paseo and the adapter as in step 1 above.
3. If the user installed the usage plugin from this checkout's old `paseo/plugins/omp-usage` folder, which no longer exists, replace it first: `paseo plugin remove omp-usage`, then install the public plugin (see [README.md](README.md#install)).
4. Read the preview with the remembered selection. An install from before feature selection has none and gets every feature, including the Gemini route; add `--without gemini` if the user does not use it.
5. `--apply`, then the Gemini adapter command if the plan changed `~/.omp/plugins`, with OMP closed.
6. Restart OMP, then `paseo reload`.
7. `--audit`.

An update keeps keys the harness does not manage, the user's own profiles, disabled providers and tools, and text outside the marked block. It retires the exact profiles and values earlier versions installed and no longer ship; leaving the Gemini route out removes the shipped `review` and `second-opinion` profiles. Leaving any other feature out later does not delete what it installed before.

## Adapting

Edit the sources here, run `bun test`, then install. An ordinary install preserves the Codex switch. Use `--gpt off` or `--gpt on` only on request; never combine it with `--only`. `--only paseo` needs current OMP settings and review guards.

- See [subscription routing](docs/routing.md#adapting-to-your-subscriptions). A native role lists candidates, but the installer projects one model and thinking level per Paseo profile. It does not inspect logins.
- A pinned review must not silently change model families. Keep the read-only launcher, its file hashes and adapter pin, the review overlay, and the two extensions in sync. Resolve `@role` bindings in the installer, not the daemon.
- A new lead needs a matching menu entry, fallback chain and prompt profile. Carbon is for a single decision, not fallback.

## The Gemini route

Set it up only on request. [docs/gemini-acp.md](docs/gemini-acp.md) has the steps. The `gemini` feature routes reviews to Helium, turns off the adapter's native tools and registers the pinned, patched adapter; it does not log in. The user decides whether their account permits this use and completes login.

## Boundaries

- Do not read, copy or print credential stores: `~/.omp/agent/agent.db`, anything under `~/.gemini` or `~/.claude`. `~/.paseo/config.json` holds a password hash; change it through the installer or with `jq`, and never print it whole.
- Do not restart the Paseo daemon while agents are running unless the user says so. `paseo reload` applies profiles, providers and plugins.
- Keep the delegation rule in `AGENTS.md`, not Paseo's `daemon.appendSystemPrompt`. Paseo passes that value to OMP as `--append-system-prompt`, which replaces any global `APPEND_SYSTEM.md` the user has. This harness does not install that file. See [docs/paseo.md](docs/paseo.md#the-delegation-rule).
- Do not copy Paseo's bundled skills into a skills folder by hand. The installer records which four are selected; the user installs them from the Paseo app. See [docs/paseo.md](docs/paseo.md#paseos-own-skills).
- Do not install ai-memory or a Paseo plugin for the user unasked, and do not copy their generated files from another machine. [docs/ai-memory.md](docs/ai-memory.md) and [docs/paseo.md](docs/paseo.md#community-plugins-next-to-this-setup) describe how each is added through its own installer.
- Do not switch off a subscription without a request. Never delete a login or remove a user's own profile as a side effect of installing.

## Changing this repository

- Run `bun test` after changes. For extension types, run `bun install --ignore-scripts` and `bun run typecheck`; these development dependencies are not needed to install the harness.
- After changing a file the review launcher hashes, or the ACP patch, update the hashes and `adapterPin` in [`omp/paseo-review.mjs`](omp/paseo-review.mjs). The pin covers the adapter's `extension` tree from the registry tarball with the patch applied.
- Keep the harness rules short, and put a rule there only when it answers a habit of one model family. Rules for every model belong in `omp/instructions/AGENTS.md`. Delegation steps belong in `omp/skills/omp-paseo-workbench/`; keep the instruction block naming that skill.
- In the docs, say what was run and what was only read in source. Sentences marked *from source* are the second kind.
- Keep machine-specific values out: host names, addresses, account names, absolute paths.
