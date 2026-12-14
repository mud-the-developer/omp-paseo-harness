#!/usr/bin/env bun
// Installs the harness into a home directory. Prints a plan and writes nothing
// unless --apply is given. Every file it changes is backed up first.
import { chmod, copyFile, lstat, mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BEGIN = "<!-- BEGIN omp-paseo-harness -->";
const END = "<!-- END omp-paseo-harness -->";
const PARTS = ["omp", "paseo"];
const OMP_CONFIG = ".omp/agent/config.yml";
const PASEO_CONFIG = ".paseo/config.json";
const skill = ".agents/skills/omp-paseo-workbench";

// how: "replace" writes the file whole, "block" keeps a marked section inside
// the user's file, "merge" combines mappings and leaves unlisted keys alone.
const FILES = [
  // Publish the restrictions before the roles that rely on them.
  ...["extensions/review-routing.ts", "extensions/model-harness.ts", "review.yml", "paseo-review.mjs",
    "agents/reviewer.md", "agents/reviewer-claude.md", "agents/plan-review.md", "agents/decision-check.md",
  ].map(path => ({ part: "omp", source: `omp/${path}`, target: `.omp/agent/${path}`, how: "replace" })),
  { part: "omp", source: "omp/antigravity-acp-provider/config.json", target: ".omp/agent/antigravity-acp-provider/config.json", how: "merge" },
  { part: "omp", source: "omp/config.yml", target: OMP_CONFIG, how: "merge" },
  { part: "omp", source: "omp/model-harness.json", target: ".agents/model-harness.json", how: "replace" },
  ...["SKILL.md", "references/native.md", "references/decision.md", "references/paseo.md"].map(path => ({
    part: "omp", source: `omp/skills/omp-paseo-workbench/${path}`, target: `${skill}/${path}`, folder: skill, how: "replace",
  })),
  { part: "omp", source: "omp/instructions/AGENTS.md", target: ".omp/agent/AGENTS.md", how: "block" },
  { part: "omp", target: ".omp/agent/APPEND_SYSTEM.md", how: "remove" },
  // The server's own setup registers it, so only an entry that is already there is switched off.
  { part: "omp", source: "omp/mcp.json", target: ".omp/agent/mcp.json", how: "merge", needsEntry: ["mcpServers", "ai-memory"], skipNote: "no readable ai-memory server entry to switch off" },
  // Paseo writes this file itself, so it must exist before anything is merged into it.
  { part: "paseo", source: "paseo/config.json", target: PASEO_CONFIG, how: "merge", needsTarget: true, skipNote: "not found: start the Paseo daemon once, then run this again" },
];

const USAGE = `Usage: bun scripts/install.mjs [--apply|--audit] [--only omp|paseo|--gpt on|off] [--home <dir>]

  --apply        write the changes (default: print the plan only)
  --audit        write nothing and exit nonzero on drift
  --gpt on|off   switch Codex in both configurations; otherwise retain the installed choice
  --only <part>  install one part: ${PARTS.join(" or ")}
  --home <dir>   install into <dir> instead of your home directory`;

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const options = { apply: false, only: undefined, home: homedir() };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--apply") options.apply = true;
    else if (arg === "--audit") options.audit = true;
    else if (arg === "--gpt") {
      const value = argv[++i];
      if (options.gpt !== undefined || !["on", "off"].includes(value)) fail("Specify --gpt on or --gpt off once");
      options.gpt = value;
    } else if (arg === "--only" || arg === "--home") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) fail(`${arg} needs a value\n\n${USAGE}`);
      options[arg.slice(2)] = value;
      i += 1;
    } else if (arg === "--help" || arg === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else fail(`unknown argument ${arg}\n\n${USAGE}`);
  }
  if (options.apply && options.audit) fail("Choose --apply or --audit, not both");
  if (options.gpt !== undefined && options.only) fail("--gpt updates both parts; do not combine it with --only");
  if (options.only !== undefined && !PARTS.includes(options.only)) fail(`--only takes ${PARTS.join(" or ")}`);
  options.home = resolve(options.home);
  return options;
}

const isMapping = value => value !== null && typeof value === "object" && !Array.isArray(value);
const hasId = entry => isMapping(entry) && typeof entry.id === "string";
const entryAt = (value, keys) => keys.reduce((node, key) => (isMapping(node) && Object.hasOwn(node, key) ? node[key] : undefined), value);

/**
 * Mappings merge key by key and the managed side wins. A managed list whose
 * entries all carry an `id` is merged by that id: a managed entry replaces the
 * existing entry with the same id, and every other existing entry stays where
 * it is. When a managed entry claims `isDefault`, the entries it did not
 * replace give theirs up. Any other value is replaced.
 */
export function merge(existing, managed) {
  if (isMapping(managed)) {
    const base = isMapping(existing) ? existing : {};
    const merged = new Map(Object.entries(base));
    for (const [key, value] of Object.entries(managed)) {
      merged.set(key, merge(Object.hasOwn(base, key) ? base[key] : undefined, value));
    }
    return Object.fromEntries(merged);
  }
  if (Array.isArray(managed) && managed.length > 0 && managed.every(hasId) && Array.isArray(existing)) {
    const byId = new Map(managed.map(entry => [entry.id, entry]));
    const claimsDefault = managed.some(entry => entry.isDefault === true);
    const placed = new Set();
    const kept = [];
    for (const entry of existing) {
      if (hasId(entry) && byId.has(entry.id)) {
        // A second existing entry with a managed id would contradict the first, so only one survives.
        if (!placed.has(entry.id)) kept.push(byId.get(entry.id));
        placed.add(entry.id);
      } else if (claimsDefault && isMapping(entry) && entry.isDefault === true) {
        const { isDefault: _dropped, ...rest } = entry;
        kept.push(rest);
      } else {
        kept.push(entry);
      }
    }
    return [...kept, ...managed.filter(entry => !placed.has(entry.id))];
  }
  return managed;
}

function blockBounds(existing) {
  const lines = existing.split("\n");
  const linesOf = marker => lines.flatMap((line, index) => (line.replace(/\r$/, "") === marker ? [index] : []));
  const mentions = marker => existing.split(marker).length - 1;
  const beginCount = mentions(BEGIN);
  const endCount = mentions(END);
  if (beginCount === 0 && endCount === 0) return undefined;
  const [begins, ends] = [linesOf(BEGIN), linesOf(END)];
  if (begins.length !== 1 || ends.length !== 1 || ends[0] < begins[0] || beginCount !== 1 || endCount !== 1) {
    throw new Error("expected one BEGIN and one END omp-paseo-harness marker, each on a line of its own; fix or remove them first");
  }
  return {
    before: lines.slice(0, begins[0]).map(line => `${line}\n`).join(""),
    after: lines.slice(ends[0] + 1).join("\n"),
  };
}

/**
 * Puts `body` between the markers, replacing an earlier block or appending a
 * new one. A marker counts only when it is a line of its own. Any other mention
 * of one is refused: replacing "everything between two mentions" could delete
 * the user's own text. Every byte outside the block is kept. The block itself
 * is written with LF line endings.
 */
export function withBlock(existing, body) {
  const block = `${BEGIN}\n${body.trim()}\n${END}\n`;
  if (existing === undefined || existing === "") return block;
  const bounds = blockBounds(existing);
  if (!bounds) {
    const gap = existing.endsWith("\n\n") ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
    return existing + gap + block;
  }
  return bounds.before + block + bounds.after;
}

function withoutBlock(existing) {
  const bounds = blockBounds(existing);
  if (!bounds) return existing;
  const { before, after } = bounds;
  // Legacy appends did not record how many LFs they added. At EOF, remove one
  // separator LF but keep the preceding line terminator and longer LF runs.
  const prefix = !after && before.endsWith("\n\n") && !before.endsWith("\n\n\n")
    ? before.slice(0, -1)
    : before;
  return (prefix + after) || undefined;
}

function parse(text, file) {
  const clean = text.replace(/^\uFEFF/, "");
  let value;
  try {
    value = file.endsWith(".json") ? JSON.parse(clean) : Bun.YAML.parse(clean);
  } catch {
    throw new Error(`${file} is not valid ${file.endsWith(".json") ? "JSON" : "YAML"}`);
  }
  // An empty YAML file parses to null.
  if (value === null || value === undefined) return {};
  if (!isMapping(value)) throw new Error(`${file} must hold a mapping at the top level`);
  return value;
}

function serialize(value, file) {
  const text = file.endsWith(".json") ? JSON.stringify(value, null, 2) : Bun.YAML.stringify(value, null, 2);
  return text.replace(/\n*$/, "\n");
}

async function readExisting(path) {
  let stat;
  try {
    stat = await lstat(path);
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
  // Renaming over a link would replace it with a plain file and detach the file it points at.
  if (stat.isSymbolicLink()) throw new Error(`${path} is a symbolic link; install into the file it points at yourself`);
  if (!stat.isFile()) throw new Error(`${path} is not a regular file`);
  if (stat.nlink > 1) throw new Error(`${path} has other hard links, which a rewrite would detach`);
  const bytes = await readFile(path);
  let text;
  try {
    // A lenient decode would turn every invalid byte into U+FFFD and the rewrite would keep it.
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error(`${path} is not valid UTF-8, so a rewrite would damage it`);
  }
  return { text, mode: stat.mode & 0o777 };
}

// User-managed roots may be links. Follow none within the installed skill itself.
async function checkOwnedFolders(home, folder, target) {
  let path = home;
  const parents = target.slice(folder.length + 1).split("/").slice(0, -1);
  for (const part of [folder, ...parents]) {
    path = join(path, part);
    let stat;
    try {
      stat = await lstat(path);
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    if (stat.isSymbolicLink()) throw new Error(`${path} is a symbolic link; install into the folder it points at yourself`);
    if (!stat.isDirectory()) throw new Error(`${path} is not a folder`);
  }
}

// Follows links; anything but a regular file (a FIFO could block a read) counts as unmarked.
async function mentionsMarker(path) {
  try {
    if (!(await stat(path)).isFile()) return false;
    const bytes = await readFile(path);
    return bytes.includes(BEGIN) || bytes.includes(END);
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "ELOOP"].includes(error.code)) return false;
    throw error;
  }
}

// Follows links, like mentionsMarker: "skip" when no readable mapping holds the
// entry, "same" when the merge would change nothing, "change" otherwise.
async function entryState(path, keys, managed) {
  let text;
  try {
    if (!(await stat(path)).isFile()) return "skip";
    text = await readFile(path, "utf8");
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "ELOOP", "EACCES"].includes(error.code)) return "skip";
    throw error;
  }
  let before;
  try {
    before = parse(text, path);
  } catch {
    return "skip";
  }
  if (!isMapping(entryAt(before, keys))) return "skip";
  return Bun.deepEquals(before, merge(before, managed), true) ? "same" : "change";
}

const codex = "openai-codex";
const isCodex = model => model.startsWith(`${codex}/`);
const previousRoutine = {
  id: "routine-review", name: "Routine review · Neon", provider: "omp",
  model: "antigravity-acp-provider/gemini-4-neon", thinkingOptionId: "high",
  notes: "Use for routine review: a quick, independent, read-only check of any code or behavior change before it is reported done.",
};

function configureOmp(before, managed, gpt) {
  const config = merge(before, managed);
  const disabled = config.disabledProviders ?? [];
  if (!Array.isArray(disabled) || disabled.some(id => typeof id !== "string")) throw new Error("Expected a list of disabledProviders");
  const off = gpt === undefined ? disabled.includes(codex) : gpt === "off";
  if (gpt !== undefined) {
    config.disabledProviders = off ? [...new Set([...disabled, codex])] : disabled.filter(id => id !== codex);
  }
  const { modelRoles, task, retry: { fallbackChains: chains }, compaction: { modelThresholds: thresholds } } = config;
  // Retire only the exact values installed by the earlier harness. Custom entries are not ours.
  if (task.agentModelOverrides.reviewer === "@review") delete task.agentModelOverrides.reviewer;
  const sol = "openai-codex/gpt-6.2-sol", astra = "openai-codex/gpt-6.2-astra";
  if (thresholds[sol] === "f380000") delete thresholds[sol];
  if (thresholds[astra] === "f400000") delete thresholds[astra];
  if (Bun.deepEquals(chains[astra], ["anthropic/claude-opus-5-5", "antigravity-acp-provider/gemini-4-neon"], true)) delete chains[astra];
  if (!off) return config;

  for (const [role, value] of Object.entries(managed.modelRoles)) {
    const routes = value.split(",").map(item => item.trim()).filter(item => !isCodex(item));
    if (!routes.length) throw new Error(`No non-GPT candidate for ${role}`);
    modelRoles[role] = routes.join(", ");
  }
  task.perCallModelAllow = task.perCallModelAllow.filter(item => !isCodex(item));
  for (const [key, chain] of Object.entries(managed.retry.fallbackChains)) {
    if (isCodex(key)) delete chains[key];
    else {
      const primary = modelRoles[key]?.split(",", 1)[0].replace(/:[a-z]+$/, "");
      chains[key] = chain.filter(item => !isCodex(item) && item !== primary);
    }
  }
  for (const key of Object.keys(managed.compaction.modelThresholds)) if (isCodex(key)) delete thresholds[key];
  return config;
}

function primary(config, role, seen = new Set()) {
  const value = config.modelRoles?.[role];
  if (seen.has(role) || typeof value !== "string") throw new Error(`Missing or cyclic role @${role}`);
  seen.add(role);
  const first = value.split(",", 1)[0].trim();
  const effort = first.match(/:(off|minimal|low|medium|high|xhigh|max|auto)$/)?.[1];
  const id = effort ? first.slice(0, -effort.length - 1) : first;
  const choice = id.startsWith("@") ? primary(config, id.slice(1), seen) : { model: id };
  if (!/^[^/\s]+\/\S+$/.test(choice.model)) throw new Error(`Invalid primary for @${role}`);
  if (effort) choice.thinkingOptionId = effort;
  return choice;
}

function configurePaseo(before, managed, config, home) {
  if (before?.daemon?.tools?.enabled === false) throw new Error("Paseo daemon.tools.enabled is false; enable agent tools explicitly first");
  const providers = managed.agents.providers;
  const old = before?.agents?.providers ?? {};
  const lead = providers["omp-lead"], ordinary = providers.omp, review = providers["omp-review"];
  if (process.platform === "win32" || typeof process.execve !== "function") {
    throw new Error("Paseo reviews require Bun 1.4.4 on Unix; use --only omp for a standalone install");
  }
  review.command = [process.execPath, join(home, ".omp/agent/paseo-review.mjs")];
  const profiles = managed.daemon.agentProfiles;
  for (const profile of profiles) {
    if (profile.model.startsWith("@")) Object.assign(profile, primary(config, profile.model.slice(1)));
  }
  // A single shared review profile is safe only as an exact Neon pin, never Astra for GPT-authored work.
  const reviewer = profiles.find(p => p.id === "review");
  if (reviewer?.provider !== "omp-review" || reviewer.model !== "antigravity-acp-provider/gemini-4-neon" ||
      reviewer.thinkingOptionId !== "high" || review.paseoTools.enabled !== false) {
    throw new Error("Paseo review must pin Neon high with host tools off");
  }
  const choice = primary(config, "default");
  const menu = ordinary.additionalModels;
  const selected = menu.find(m => m.id === choice.model);
  if (!selected?.thinkingOptions.some(o => o.id === choice.thinkingOptionId)) {
    throw new Error("Add the OMP default model and thinking level to the Paseo catalog");
  }
  selected.isDefault = true;
  for (const option of selected.thinkingOptions) {
    if (option.id === choice.thinkingOptionId) option.isDefault = true;
    else delete option.isDefault;
  }
  lead.additionalModels = menu;
  // Carry pre-split restrictions into the new lead, not the ordinary agent's new delegation ban.
  const ordinaryDisabled = old.omp?.paseoTools?.disabledTools ?? [];
  const leadDisabled = old["omp-lead"]?.paseoTools?.disabledTools ?? ordinaryDisabled;
  for (const [provider, existing] of [[ordinary, ordinaryDisabled], [lead, leadDisabled]]) {
    if (!Array.isArray(existing)) throw new Error("Expected a list of disabledTools");
    provider.paseoTools.disabledTools = [...new Set([...provider.paseoTools.disabledTools, ...existing])];
  }
  const result = merge(before, managed);
  result.daemon.agentProfiles = result.daemon.agentProfiles.filter(p => !Bun.deepEquals(p, previousRoutine, true));
  const fable = {
    id: "anthropic/claude-fable-5-2", label: "Claude Fable 5.2",
    thinkingOptions: selected.thinkingOptions.map(({ id, label }) => id === "medium" ? { id, label, isDefault: true } : { id, label }),
  };
  for (const name of ["omp", "omp-lead"]) {
    const provider = result.agents.providers[name];
    provider.additionalModels = provider.additionalModels.filter(item =>
      !Bun.deepEquals(item, fable, true) &&
      !(config.disabledProviders?.includes(codex) && menu.some(m => isCodex(m.id) && m.id === item?.id)));
  }
  return result;
}

async function installedPolicy(home) {
  // Do not publish profiles against an older launcher, unguarded extension or stale role list.
  let policy;
  for (const file of FILES) {
    if (file.target !== OMP_CONFIG && !file.target.startsWith(".omp/agent/extensions/") &&
        !["omp/review.yml", "omp/paseo-review.mjs", "omp/antigravity-acp-provider/config.json"].includes(file.source)) continue;
    const installed = await readExisting(join(home, file.target));
    const source = await readFile(join(repo, file.source), "utf8");
    if (installed && file.how === "merge") {
      const current = parse(installed.text, file.target);
      const managed = parse(source, file.source);
      const expected = file.target === OMP_CONFIG ? configureOmp(current, managed) : merge(current, managed);
      if (Bun.deepEquals(current, expected, true)) {
        if (file.target === OMP_CONFIG) policy = current;
        continue;
      }
    } else if (installed?.text === source) continue;
    throw new Error(`Missing or stale ${file.target}; install both parts together`);
  }
  return policy;
}

async function planFile(file, home, state) {
  const target = join(home, ...file.target.split("/"));
  if (file.folder) await checkOwnedFolders(home, file.folder, file.target);
  if (file.how === "remove") {
    // The harness no longer owns this file: leave a link, a shared file or any
    // file without a marker alone, and apply the write guards only when a block
    // would have to be removed.
    if (!(await mentionsMarker(target))) return { ...file, action: "same", path: target };
    // Decide on the guarded read: the file may have changed since the probe.
    const existing = await readExisting(target);
    const content = existing ? withoutBlock(existing.text) : undefined;
    if (!existing || content === existing.text) return { ...file, action: "same", path: target };
    return { ...file, action: "remove", path: target, content, existed: true, mode: existing.mode };
  }
  const source = await readFile(join(repo, ...file.source.split("/")), "utf8");
  if (file.needsEntry) {
    // An optional switch: a file it would not change never goes through the write guards.
    const state = await entryState(target, file.needsEntry, parse(source, file.source));
    if (state !== "change") return { ...file, action: state, path: target };
  }
  const existing = await readExisting(target);
  if (!existing && file.needsTarget) return { ...file, action: "skip" };
  let content;
  let unchanged;
  if (file.how === "merge") {
    const managed = parse(source, file.source);
    const before = existing ? parse(existing.text, target) : undefined;
    // Decide on the guarded read: the file may have changed since the probe.
    if (file.needsEntry && !isMapping(entryAt(before, file.needsEntry))) return { ...file, action: "skip" };
    let merged;
    if (file.target === OMP_CONFIG) {
      merged = configureOmp(before, managed, state.gpt);
      state.config = merged;
    } else if (file.target === PASEO_CONFIG) {
      merged = configurePaseo(before, managed, state.config ?? await installedPolicy(home), home);
    } else merged = merge(before, managed);
    // Preserve comments for a new file only when no subscription or launch setting was rendered.
    content = !before && Bun.deepEquals(merged, managed, true) ? source : serialize(merged, file.target);
    // Compare values, not text: a file that already holds every managed key keeps its comments and layout.
    unchanged = before !== undefined && Bun.deepEquals(before, merged, true);
  } else {
    content = file.how === "replace" ? source : withBlock(existing?.text, source);
    unchanged = existing?.text === content;
  }
  const action = !existing ? "create" : unchanged ? "same" : file.how;
  return { ...file, action, path: target, content, existed: Boolean(existing), mode: existing?.mode ?? 0o600 };
}

async function writeAtomically(path, content, mode) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.omp-paseo-harness-${process.pid}.tmp`;
  let created = false;
  try {
    const handle = await open(temporary, "wx", mode);
    created = true;
    try {
      // The mode given to open() is cut down by the umask.
      await handle.chmod(mode);
      await handle.writeFile(content);
    } finally {
      await handle.close();
    }
    await rename(temporary, path);
    created = false;
  } finally {
    if (created) await rm(temporary, { force: true });
  }
}

async function main() {
  const { apply, audit, only, home, gpt } = parseArgs(process.argv.slice(2));
  const state = { gpt };
  const planned = [];
  for (const file of FILES.filter(entry => only === undefined || entry.part === only)) {
    try {
      planned.push(await planFile(file, home, state));
    } catch (error) {
      // Plan everything before writing anything, so one bad file leaves the rest untouched.
      fail(error.message);
    }
  }

  console.log(`${audit ? "AUDIT" : apply ? "APPLY" : "DRY-RUN"}  home=${home}`);
  for (const file of planned) {
    const note = file.action === "skip" ? `  (${file.skipNote})` : "";
    console.log(`  ${file.action.padEnd(8)}${file.target}${note}`);
  }
  const writes = planned.filter(file => !["same", "skip"].includes(file.action));
  if (audit && writes.length) fail(`${writes.length} managed file(s) differ`);
  if (writes.length === 0) {
    console.log("Nothing to change.");
    return;
  }
  if (!apply) {
    console.log(`Run again with --apply to write ${writes.length} file(s).`);
    return;
  }

  const stamp = `${new Date().toISOString().replaceAll(":", "-")}-${process.pid}`;
  const backup = join(home, ".omp", "config-backups", `omp-paseo-harness-${stamp}`);
  const existed = writes.filter(entry => entry.existed);
  // Printed first, so the path is known even when a copy or a write fails.
  if (existed.length > 0) console.log(`Backup of the files that existed: ${backup}`);
  for (const file of existed) {
    const saved = join(backup, ...file.target.split("/"));
    try {
      await mkdir(dirname(saved), { recursive: true, mode: 0o700 });
      await copyFile(file.path, saved);
      await chmod(saved, file.mode);
    } catch (error) {
      fail(`could not back up ${file.target}, so nothing was installed: ${error.message}`);
    }
  }
  const written = [];
  for (const file of writes) {
    try {
      if (file.content === undefined) await rm(file.path);
      else await writeAtomically(file.path, file.content, file.mode);
    } catch (error) {
      console.error(`error: could not write ${file.target}: ${error.message}`);
      console.error(written.length > 0 ? `Already written: ${written.join(", ")}` : "Nothing was written.");
      process.exit(1);
    }
    written.push(file.target);
  }

  if (writes.some(file => file.part === "omp")) console.log("Restart OMP to load the configuration.");
  if (writes.some(file => file.part === "paseo")) {
    console.log("Run `paseo reload`, then install the usage plugin:");
    console.log(`  paseo plugin install ${join(repo, "paseo", "plugins", "omp-usage")}`);
  }
}

if (import.meta.main) await main();
