# The Gemini route (optional)

[README](../README.md) · [Routing](routing.md) · [Model harness](model-harness.md) · [Paseo](paseo.md)

Neon handles independent reviews, Hydrogen is a fallback for small jobs and Carbon is an optional decision check. The route uses a third-party extension and Google's `agy` command. **The installer disables Gemini native tools. It does not install an adapter, change your login or grant a permission mode.** Without Gemini, use [another independent reviewer](routing.md#adapting-to-your-subscriptions).

## Before you start

- **Check that your account may be used this way.** The setup calls Gemini from unattended agents through an extension Google did not write. That Google publishes the CLI is not approval of this use. Read the [Antigravity terms](https://antigravity.google/terms) and what your plan allows. This is your decision, not the installer's and not an agent's.
- **Keep native tools disabled.** They run outside OMP's per-agent allowlist. Use `follow` to inherit OMP approval settings, or `default` for the adapter's default permissions. `follow` is not a sandbox: an OMP session with automatic approval can still approve operations.

## What is involved

| Piece | Value |
| --- | --- |
| Extension | [`omp-antigravity-acp-provider`](https://github.com/SenCha930511/omp-antigravity-acp-provider) [0.3.9](https://registry.npmjs.org/omp-antigravity-acp-provider/0.3.9) (MIT). Requires Node.js 22.19 or later. |
| CLI | Google's `agy`, 1.5.3 or later, on the `PATH` of whatever starts OMP |
| Model names | `antigravity-acp-provider/<model>`. Not the built-in `antigravity-cli/*`. |
| Used by | `review` and `review_claude` prefer Neon, and the `second-opinion` profile pins Carbon. Ordinary work can use fallback chains; reviews cannot silently substitute another model. |

## Steps

1. **Check the CLI** in the environment that starts OMP. If Paseo starts OMP, that is the daemon's environment, not your terminal's.

   ```sh
   agy acp --version
   ```

   With `runtimeSource: "cli"` the extension stops when it cannot find `agy`; it does not fall back to a bundled runtime.

2. **Add the extension** to `~/.omp/plugins/package.json`, keeping what is there:

   ```json
   { "dependencies": { "omp-antigravity-acp-provider": "0.3.9" } }
   ```

   Then install with OMP closed. An agent that runs inside OMP cannot do this part; it hands the command to the user:

   ```sh
   bun install --cwd "$HOME/.omp/plugins" --ignore-scripts --omit=peer
   ```

3. **Configure it.** Merge these keys into `~/.omp/agent/antigravity-acp-provider/config.json`. Preserve unrelated state. If upgrading from the earlier instructions, replace `yolo` before using the review provider.

   ```json
   { "runtimeSource": "cli", "permissions": "follow", "nativeTools": "disabled" }
   ```

4. **Log in.** This interactive step belongs to the account owner. See the extension's instructions for login on your platform.

   ```sh
   agy acp --login
   env -u GEMINI_API_KEY -u GOOGLE_API_KEY omp
   ```

   In OMP, run `/login` and choose **Google Antigravity (ACP)**. The `env -u` matters: with an API key in the environment, the extension can authenticate with the key under the same model names, and then you pay per token.

5. **Verify.** `/antigravity-acp account` must report an OAuth login under `ACP authentication`. `Login: ready` alone does not prove it. Then run `/antigravity-acp refresh`, pick a model in `/model`, send one prompt, and check that `omp usage` lists the Antigravity quota.

### Isolated Paseo review

The [review launcher](../omp/paseo-review.mjs) uses Bun to run OMP with the review overlay. It checks the extension tree against the unmodified 0.3.9 package, then reads effective tool policy including the older `omp-tools.json` defaults. A changed adapter, native tools or automatic adapter permissions block review startup. Without the adapter, an explicit Gemini review is refused; an Opus plan check does not require it.

Use the default OMP home for this workflow. Leave native tools disabled throughout a session. The launcher checks startup, not a later human change to the adapter's settings. The upstream package is not patched here.

## Behavior to expect

- A quota notice in an answer is not a verdict. Use a fresh, eligible non-author model if the workbench allows one. Carbon and Neon draw on the same subscription.
- Tool availability depends on the bridge. If the lead lacks `create_agent`, it cannot start a watched Paseo worker.
- Keep Gemini out of the automatic Advisor role. Automatic final-answer review is disabled.

The adapter fingerprint comes from the registry tarball verified against its published SHA-512 integrity value. The test suite uses no account. A valid fingerprint is not evidence of a successful login, a live Gemini reply or available quota.
