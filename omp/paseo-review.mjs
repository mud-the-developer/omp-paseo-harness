// Paseo appends a session-specific extension. OMP's trusted mode accepts only
// explicit files, never a project extension or plugin discovered in the checkout.
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";

// npm omp-antigravity-acp-provider@0.4.5 package/extension tree after the harness patch
// omp/plugins/patches/omp-antigravity-acp-provider@0.4.5.patch.
export const adapterPin = "05d70249dba50bf5e1fb80793b2078b07636337b30c05bf11dc7b4ab5e5781b9";
export const reviewFiles = {
  ".omp/agent/review.yml": "1440ad4cd3a56b8946ab708b404dfc2309ae184e082d07fd341141cfe0e279ba",
  ".omp/agent/extensions/review-routing.ts": "845da1d4c67e24e79452cb2e8dcc7d7f4e3457a816b1a2bd7fd4bf91eff8435d",
  ".omp/agent/extensions/model-harness.ts": "854bc69b94fc6aaa2689dd500a56e57f9c1335211b63da16c408b285a0125e28",
};
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

// Cover all adapter modules, including its bundled runtime.
export function adapterDigest(dir) {
  const hash = createHash("sha256");
  for (const name of readdirSync(dir, { recursive: true }).sort()) {
    const file = join(dir, name);
    const stat = lstatSync(file);
    if (stat.isDirectory()) continue;
    if (!stat.isFile()) throw new Error(`Unexpected adapter entry: ${name}`);
    hash.update(`${name}\0${digest(readFileSync(file))}\n`);
  }
  return hash.digest("hex");
}

async function optionalAdapter(home) {
  const name = "omp-antigravity-acp-provider";
  let root;
  try {
    root = realpathSync(join(home, ".omp/plugins/node_modules", name, "extension"));
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  if (adapterDigest(root) !== adapterPin) throw new Error("Paseo reviews require omp-antigravity-acp-provider 0.4.5 with the harness patch. Run bun install --cwd ~/.omp/plugins --ignore-scripts --omit=peer with OMP closed.");
  const { loadAdapterConfig } = await import(join(root, "adapter-config.ts"));
  const { loadToolPolicy } = await import(join(root, "tool-policy.ts"));
  const state = join(home, ".omp/agent/antigravity-acp-provider");
  const policy = loadAdapterConfig(join(state, "config.json"), loadToolPolicy(join(state, "omp-tools.json")));
  if (policy.nativeTools !== "disabled" || !["default", "follow"].includes(policy.permissions)) {
    throw new Error("Paseo reviews require disabled native tools and default or follow permissions");
  }
  return join(root, "index.ts");
}

function integration(file) {
  const dir = dirname(file);
  const privateEntry = stat => stat.uid === process.getuid() && (stat.mode & 0o077) === 0;
  const parent = lstatSync(dir);
  const child = lstatSync(file);
  if (!isAbsolute(file) || basename(file) !== "paseo-integration.mjs" ||
      !/^paseo-omp-integration-[a-zA-Z0-9]{6}$/.test(basename(dir)) || realpathSync(dirname(dir)) !== realpathSync(tmpdir()) ||
      !parent.isDirectory() || !privateEntry(parent) || !child.isFile() || !privateEntry(child)) {
    throw new Error("Expected the private Paseo integration extension");
  }
  return realpathSync(file);
}

export async function reviewArgs(args, home) {
  const files = [];
  for (const [name, expected] of Object.entries(reviewFiles)) {
    const file = realpathSync(join(home, name));
    if (digest(readFileSync(file)) !== expected) throw new Error(`Missing or changed review dependency: ${name}`);
    if (name.endsWith(".ts")) files.push(file);
  }
  if ((args.length === 1 && args[0] === "--version") ||
      (args.length === 2 && args[0] === "update" && args[1] === "--check")) return args;
  if (args[0] !== "--mode" || args[1] !== "rpc-ui") throw new Error("Expected a Paseo review session");
  const result = ["--mode", "rpc-ui", "--no-lsp", "--tools", "read,grep,glob"];
  const values = new Set(["--approval-mode", "--model", "--thinking", "--session", "--smol", "--slow", "--plan"]);
  let bridge;
  const provider = await optionalAdapter(home);
  for (let i = 2; i < args.length; i++) {
    const flag = args[i];
    // Catalog and controls probes skip skill discovery and title generation.
    if (flag === "--no-session" || flag === "--no-skills" || flag === "--no-title") { result.push(flag); continue; }
    const value = args[++i];
    if (!value || value.startsWith("-")) throw new Error("Invalid review argument");
    if (flag === "--model" && !provider && /^(antigravity-acp-provider\/|gemini-)/.test(value)) {
      throw new Error("No Antigravity adapter for this review. Choose a different independent reviewer.");
    }
    if (flag === "--extension" && !bridge) bridge = integration(value);
    else if (values.has(flag)) result.push(flag, value);
    else throw new Error("Unexpected review argument");
  }
  if (!bridge) throw new Error("Missing Paseo integration extension");
  if (provider) files.push(provider);
  for (const file of [...files, bridge]) result.push("--trusted-extension", file);
  return result;
}

if (import.meta.main) {
  const home = homedir();
  const args = await reviewArgs(process.argv.slice(2), home);
  const omp = Bun.which("omp");
  if (!omp) throw new Error("Paseo needs omp on PATH");
  process.execve(omp, ["omp", ...args], {
    ...process.env, PI_CONFIG_DIR: ".omp", PI_CODING_AGENT_DIR: join(home, ".omp/agent"),
    PI_CONFIG_FILES: "~/.omp/agent/review.yml",
  });
}
