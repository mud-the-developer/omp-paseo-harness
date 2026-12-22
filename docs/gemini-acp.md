# The Gemini route (optional)

[README](../README.md) · [Routing](routing.md) · [Model harness](model-harness.md) · [Paseo](paseo.md)

Helium at xhigh handles independent reviews, Neon and Hydrogen are fallbacks and Carbon is an optional decision check. The route uses a third-party extension and Google's `agy` command. It is the installer's `gemini` feature: leave it out with `--without gemini`. **The installer disables Gemini native tools and registers the pinned, patched extension. It does not run `bun install`, change your login or grant a permission mode.** Without Gemini, use [another independent reviewer](routing.md#adapting-to-your-subscriptions).

## Before you start

- **Check that your account may be used this way.** The setup calls Gemini from unattended agents through an extension Google did not write. That Google publishes the CLI is not approval of this use. Read the [Antigravity terms](https://antigravity.google/terms) and what your plan allows. This is your decision, not the installer's and not an agent's.
- **Keep native tools disabled.** They run outside OMP's per-agent allowlist. Use `follow` to inherit OMP approval settings, or `default` for the adapter's default permissions. `follow` is not a sandbox: an OMP session with automatic approval can still approve operations.
- **Helium is the harness's choice for review, not Google's.** Google describes Helium as an executor and Neon or Carbon as the models for review. The harness reviews on Helium xhigh because it spends less of the Antigravity quota than Neon high. To review on Neon high instead, change `review` and `review_claude` in [`omp/config.yml`](../omp/config.yml) and the Paseo `review` check in the installer together, then run `bun test`.

## What is involved

| Piece | Value |
| --- | --- |
| Extension | [`omp-antigravity-acp-provider`](https://github.com/SenCha930511/omp-antigravity-acp-provider) [0.4.5](https://registry.npmjs.org/omp-antigravity-acp-provider/0.4.5) (MIT, [license](../third-party/LICENSE.antigravity-acp-provider.txt)). Requires Node.js 22.19 or later. |
| Patch | [`omp/plugins/patches/omp-antigravity-acp-provider@0.4.5.patch`](../omp/plugins/patches/omp-antigravity-acp-provider@0.4.5.patch) changes the extension's table of model limits in `extension/runtime/models.ts` and the bundled `extension/runtime.mjs`: it adds Helium with 512,000 tokens of context and 65,536 of output, and lowers every Gemini entry from 1,048,576 to the 512,000-token context Antigravity enforces. Nothing else changes. |
| CLI | Google's `agy`, 1.5.3 or later, on the `PATH` of whatever starts OMP |
| Model names | `antigravity-acp-provider/<model>`. Not the built-in `antigravity-cli/*`. |
| Used by | `review` and `review_claude` prefer Helium xhigh, and the Paseo `review` profile pins it. The `second-opinion` profile pins Carbon. Ordinary work can use fallback chains; reviews cannot silently substitute another model. |

## Steps

1. **Check the CLI** in the environment that starts OMP. If Paseo starts OMP, that is the daemon's environment, not your terminal's.

   ```sh
   agy acp --version
   ```

   With `runtimeSource: "cli"` the extension stops when it cannot find `agy`; it does not fall back to a bundled runtime.

2. **Run the installer with the `gemini` feature** (the default). It copies the patch to `~/.omp/plugins/patches/` and adds two entries to `~/.omp/plugins/package.json`, keeping every other key and dependency:

   ```json
   {
     "dependencies": { "omp-antigravity-acp-provider": "0.4.5" },
     "patchedDependencies": { "omp-antigravity-acp-provider@0.4.5": "patches/omp-antigravity-acp-provider@0.4.5.patch" }
   }
   ```

   An upgrade drops the registration of the harness patch for 0.4.4 and leaves its unused file in place. It refuses a different patch already registered for the extension, at this or another version. It also merges these keys into `~/.omp/agent/antigravity-acp-provider/config.json`, keeping unrelated state:

   ```json
   { "runtimeSource": "cli", "permissions": "follow", "nativeTools": "disabled" }
   ```

3. **Install the extension** with OMP closed. Bun applies the registered patch while it installs. An agent that runs inside OMP cannot do this part; it hands the command to the user:

   ```sh
   bun install --cwd "$HOME/.omp/plugins" --ignore-scripts --omit=peer
   ```

   `bun scripts/install.mjs --audit` then checks that the installed extension is 0.4.5 and carries the patch.

4. **Log in.** This interactive step belongs to the account owner. See the extension's instructions for login on your platform.

   ```sh
   agy acp --login
   env -u GEMINI_API_KEY -u GOOGLE_API_KEY omp
   ```

   In OMP, run `/login` and choose **Google Antigravity (ACP)**. Keep the `env -u`: with an API key in the environment, the extension can authenticate with the key under the same model names, and then you pay per token.

5. **Verify.** `/antigravity-acp account` must report an OAuth login under `ACP authentication`. `Login: ready` alone does not prove it. Then run `/antigravity-acp refresh`, pick a model in `/model`, send one prompt, and check that `omp usage` lists the Antigravity quota.

### Isolated Paseo review

The [review launcher](../omp/paseo-review.mjs) uses Bun to run OMP with the review overlay. It hashes the extension's `extension` tree and compares it with `adapterPin`: the 0.4.5 registry tarball with the harness patch applied. It then reads effective tool policy including the older `omp-tools.json` defaults. An unpatched or otherwise changed adapter, native tools or automatic adapter permissions block review startup; the error names the `bun install` command above. Without the adapter, an explicit Gemini review is refused; an Opus plan check does not require it.

Use the default OMP home for this workflow. Leave native tools disabled throughout a session. The launcher checks startup, not a later human change to the adapter's settings.

## Behavior to expect

- A quota notice in an answer is not a verdict. Use a fresh, eligible non-author model if the workbench allows one. Helium, Neon and Carbon draw on the same subscription.
- Tool availability depends on the bridge. If the lead lacks `create_agent`, it cannot start a watched Paseo worker.
- Keep Gemini out of the automatic Advisor role. Automatic final-answer review is disabled.

The pin was computed from the 0.4.5 registry tarball with the patch applied, and matched the tree that `bun install` produced from the installer's registration in a scratch home. The test suite uses no account. A valid fingerprint is not evidence of a successful login, a live Gemini reply or available quota.
