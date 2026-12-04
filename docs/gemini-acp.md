# The Gemini route (optional)

[README](../README.md) · [Routing](routing.md) · [Model harness](model-harness.md) · [Paseo](paseo.md)

The configuration names two Gemini models, `antigravity-acp-provider/gemini-4-neon` and `…/gemini-4-hydrogen`. They are reached through a third-party OMP extension that starts Google's official `agy` CLI. **This repository does not install the extension, configure it or log in.** This page gives the steps in enough detail for you, or an agent you ask, to do it. Without the route, OMP skips those candidates; see [what to change](routing.md#adapting-to-your-subscriptions).

## Before you start

- **Check that your account may be used this way.** The setup calls Gemini from unattended agents through an extension Google did not write. That Google publishes the CLI is not approval of this use. Read the [Antigravity terms](https://antigravity.google/terms) and what your plan allows. This is your decision, not the installer's and not an agent's.
- **It runs without permission prompts.** The setting below passes `--dangerously-skip-permissions` to `agy`. Reviewers started by a lead have nobody to answer a prompt.

## What is involved

| Piece | Value |
| --- | --- |
| Extension | [`omp-antigravity-acp-provider`](https://github.com/SenCha930511/omp-antigravity-acp-provider) 0.3.7 (MIT). Needs Node.js 22.19 or later. |
| CLI | Google's `agy`, 1.5.3 or later, on the `PATH` of whatever starts OMP |
| Model names | `antigravity-acp-provider/<model>`. Not the built-in `antigravity-cli/*`. |
| Used by | Second candidate in OMP's `review` and `review_claude` roles; starting model for the opt-in Paseo profiles `review` and `routine-review`; final fallback in several chains |

## Steps

1. **Check the CLI** in the environment that starts OMP. If Paseo starts OMP, that is the daemon's environment, not your terminal's.

   ```sh
   agy acp --version
   ```

   With `runtimeSource: "cli"` the extension stops when it cannot find `agy`; it does not fall back to a bundled runtime.

2. **Add the extension** to `~/.omp/plugins/package.json`, keeping what is there:

   ```json
   { "dependencies": { "omp-antigravity-acp-provider": "0.3.7" } }
   ```

   Then install with OMP closed. An agent that runs inside OMP cannot do this part; it hands the command to the user:

   ```sh
   bun install --cwd "$HOME/.omp/plugins" --ignore-scripts --omit=peer
   ```

3. **Configure it.** Merge these two keys into `~/.omp/agent/antigravity-acp-provider/config.json`. The file also holds the extension's own state, so do not replace it.

   ```json
   { "runtimeSource": "cli", "permissions": "yolo" }
   ```

4. **Log in.** This is interactive and yours to do. We ran it only with the patch described under the steps, so treat the sequence as unverified on an unmodified extension.

   ```sh
   agy acp --login
   env -u GEMINI_API_KEY -u GOOGLE_API_KEY omp
   ```

   In OMP, run `/login` and choose **Google Antigravity (ACP)**. The `env -u` matters: with an API key in the environment, the extension can authenticate with the key under the same model names, and then you pay per token.

5. **Verify.** `/antigravity-acp account` must report an OAuth login under `ACP authentication`. `Login: ready` alone does not prove it. Then run `/antigravity-acp refresh`, pick a model in `/model`, send one prompt, and check that `omp usage` lists the Antigravity quota.

**Headless machines.** Step 4 was done on the source workstation over SSH with a local patch to the extension that links an existing `agy` login without opening a browser. That patch is not part of this repository. The unpatched login flow was not run by us, on 0.3.5 or 0.3.7; follow the extension's README for it.

## Behavior to expect

- **A used-up quota does not fail.** `agy` answers `⚠ Individual quota reached` as normal text and extension 0.3.5 did not classify it as an error. *From source:* 0.3.7 recognizes a fixed list of `agy`'s `⚠` lines as failures, and this one is not on it. Only `retry.usageAwareFallback` moves the session on, and only between requests: a request that runs out midway ends with that line.
- **It is slow.** A short review took 25 to 72 seconds.
- **No `tool_choice`, no response format.** The ACP bridge cannot set them, which is why these models are never the first candidate of a role that needs structured output.
- **A Gemini lead cannot start Paseo agents.** The extension drops tools whose schema uses `propertyNames`, including `create_agent`. This was seen with 0.3.5; *from source*, 0.3.7 still rejects a tool whose schema has a validation keyword it does not know, and `propertyNames` is one.
- **Keep it out of the `advisor` role.** See [the Advisor](routing.md#the-advisor).
- **Hydrogen is untested.** It was added after the Gemini quota was gone and has not answered a request here.

Checked with OMP 19.2.1, `agy` 1.5.22 and extension 0.3.5 on Linux: one model response over a login that had been linked earlier. With OMP 19.4.3, an unmodified 0.3.7 installed by steps 2 and 3 into a scratch home that held this repository's configuration loaded and registered `/antigravity-acp`. On the source workstation, the locally patched 0.3.7 with `agy` 1.5.24 reported the Gemini quota to `omp usage`. No model has answered through 0.3.7 here yet: the weekly Gemini quota was 98% used, so OMP's usage reserve sent the test prompt to the next candidate. When you change a version, read the extension's release notes and verify again.
