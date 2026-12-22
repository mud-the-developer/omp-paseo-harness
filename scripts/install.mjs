#!/usr/bin/env bun
// Installs the harness into a home directory. Prints a plan and writes nothing
// unless --apply is given. Every file it changes is backed up first.
import { createHash } from "node:crypto";
import { chmod, copyFile, lstat, mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { adapterDigest, adapterPin } from "../omp/paseo-review.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BEGIN = "<!-- BEGIN omp-paseo-harness -->";
const END = "<!-- END omp-paseo-harness -->";
const PARTS = ["omp", "paseo"];
const OMP_CONFIG = ".omp/agent/config.yml";
const PASEO_CONFIG = ".paseo/config.json";
const PLUGINS = ".omp/plugins/package.json";
const STATE = ".omp/agent/omp-paseo-harness.json";
const skill = ".agents/skills/omp-paseo-workbench";
const { supported: SUPPORTED } = (await Bun.file(join(repo, "package.json")).json()).harness;
const ACP = "omp-antigravity-acp-provider";
const ACP_VERSION = (await Bun.file(join(repo, "omp/plugins/package.json")).json()).dependencies[ACP];
const PATCH_KEY = `${ACP}@${ACP_VERSION}`;
const PATCH_REF = `patches/${PATCH_KEY}.patch`;
// Harness patches for earlier adapter versions, by the SHA-256 of the published file.
const RETIRED_PATCHES = { "0.4.4": "3c94b87df91d27099d828f8b52c488cb5f7571e8d99f4dd73d7ae4c87fca8bb2" };
// The line the harness patch adds to the adapter's model table.
const HELIUM_LIMITS = `"gemini-helium": { contextWindow: 512_000, maxTokens: 65_536 }`;

/**
 * Each feature can be left out. A feature that relies on another names it in
 * `needs`, and a selection that misses one is refused before anything is read.
 */
export const FEATURES = {
  roles: { needs: [], about: "roles, fallback chains and per-call model limits in ~/.omp/agent/config.yml" },
  review: { needs: ["roles"], about: "review routing extension, reviewer agents, review overlay and Paseo review launcher" },
  "harness-rules": { needs: [], about: "model-harness extension and per-family rules" },
  gemini: { needs: ["roles"], about: "Gemini route: Helium reviews, Neon, Hydrogen and Carbon candidates, adapter settings and the 512K ACP patch" },
  workbench: { needs: ["review"], about: "omp-paseo-workbench skill for staged work, review and Paseo agents" },
  instructions: { needs: ["workbench"], about: "approval and delegation block in ~/.omp/agent/AGENTS.md" },
  "paseo-profiles": { needs: ["roles", "review", "harness-rules"], about: "Paseo providers, profiles and model menus" },
  "paseo-skills": { needs: [], about: "Paseo skill selection (four Paseo skills)" },
  "ai-memory-off": { needs: [], about: "switch off a registered ai-memory MCP server" },
  "extended-context": { needs: [], about: "extendedContext: true in ~/.omp/agent/config.yml" },
};
const ALL = Object.keys(FEATURES);

// how: "replace" writes the file whole, "block" keeps a marked section inside
// the user's file, "merge" combines mappings and leaves unlisted keys alone.
// A file belongs to the features it lists and is planned when any of them is selected.
const FILES = [
  // Publish the restrictions before the roles that rely on them.
  ...["extensions/review-routing.ts", "extensions/model-harness.ts", "review.yml", "paseo-review.mjs",
    "agents/reviewer.md", "agents/reviewer-claude.md", "agents/plan-review.md", "agents/decision-check.md",
  ].map(path => ({
    part: "omp", source: `omp/${path}`, target: `.omp/agent/${path}`, how: "replace",
    features: [path === "extensions/model-harness.ts" ? "harness-rules" : "review"],
  })),
  { part: "omp", source: "omp/antigravity-acp-provider/config.json", target: ".omp/agent/antigravity-acp-provider/config.json", how: "merge", features: ["gemini"] },
  // Bun needs the patch on disk before the manifest that registers it.
  { part: "omp", source: `omp/plugins/${PATCH_REF}`, target: `.omp/plugins/${PATCH_REF}`, how: "replace", features: ["gemini"] },
  { part: "omp", source: "omp/plugins/package.json", target: PLUGINS, how: "merge", features: ["gemini"] },
  { part: "omp", source: "omp/config.yml", target: OMP_CONFIG, how: "merge", features: ["roles", "extended-context"] },
  { part: "omp", source: "omp/model-harness.json", target: ".agents/model-harness.json", how: "replace", features: ["harness-rules"] },
  ...["SKILL.md", "references/native.md", "references/decision.md", "references/paseo.md"].map(path => ({
    part: "omp", source: `omp/skills/omp-paseo-workbench/${path}`, target: `${skill}/${path}`, folder: skill, how: "replace", features: ["workbench"],
  })),
  { part: "omp", source: "omp/instructions/AGENTS.md", target: ".omp/agent/AGENTS.md", how: "block", features: ["instructions"] },
  { part: "omp", target: ".omp/agent/APPEND_SYSTEM.md", how: "remove", features: ["instructions"] },
  // The server's own setup registers it, so only an entry that is already there is switched off.
  { part: "omp", source: "omp/mcp.json", target: ".omp/agent/mcp.json", how: "merge", features: ["ai-memory-off"], needsEntry: ["mcpServers", "ai-memory"], skipNote: "no readable ai-memory server entry to switch off" },
  // Paseo writes this file itself, so it must exist before anything is merged into it.
  { part: "paseo", source: "paseo/config.json", target: PASEO_CONFIG, how: "merge", features: ["paseo-profiles", "paseo-skills"], needsTarget: true, skipNote: "not found: start the Paseo daemon once, then run this again" },
];

const USAGE = `Usage: bun scripts/install.mjs [--apply|--audit] [--features <list>] [--without <list>]
                          [--only omp|paseo|--gpt on|off] [--home <dir>]

  --apply            write the changes (default: print the plan only)
  --audit            write nothing and exit nonzero on drift
  --features <list>  install only these comma-separated features
  --without <list>   leave these features out (repeatable)
  --gpt on|off       switch Codex in both configurations; otherwise retain the installed choice
  --only <part>      install one part: ${PARTS.join(" or ")}
  --home <dir>       install into <dir> instead of your home directory

Without --features, the selection recorded by the last --apply is used, or every feature.
Features:
${ALL.map(name => `  ${name.padEnd(17)}${FEATURES[name].about}${FEATURES[name].needs.length ? ` (needs ${FEATURES[name].needs.join(", ")})` : ""}`).join("\n")}`;

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function featureList(arg, value) {
  if (!value || value.startsWith("--")) fail(`${arg} needs a value\n\n${USAGE}`);
  const names = value.split(",").map(name => name.trim()).filter(Boolean);
  const unknown = names.filter(name => !ALL.includes(name));
  if (!names.length || unknown.length) fail(`unknown feature ${unknown.join(", ") || "list"}; choose from ${ALL.join(", ")}`);
  return names;
}

function parseArgs(argv) {
  const options = { apply: false, only: undefined, home: homedir(), without: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--apply") options.apply = true;
    else if (arg === "--audit") options.audit = true;
    else if (arg === "--gpt") {
      const value = argv[++i];
      if (options.gpt !== undefined || !["on", "off"].includes(value)) fail("Specify --gpt on or --gpt off once");
      options.gpt = value;
    } else if (arg === "--features") {
      if (options.features) fail("Give --features once");
      options.features = featureList(arg, argv[++i]);
    } else if (arg === "--without") {
      options.without.push(...featureList(arg, argv[++i]));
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

/** Applies --without to a base selection and refuses one that misses a needed feature. */
export function resolveFeatures(base, without = []) {
  const selected = new Set(base.filter(name => !without.includes(name)));
  if (!selected.size) throw new Error("Select at least one feature");
  const missing = [...selected].flatMap(name =>
    FEATURES[name].needs.filter(need => !selected.has(need)).map(need => `${name} needs ${need}`));
  if (missing.length) {
    throw new Error(`Inconsistent feature selection: ${missing.join("; ")}. Add the needed features or leave the dependent ones out; nothing was written`);
  }
  return ALL.filter(name => selected.has(name));
}

async function rememberedFeatures(home) {
  const existing = await readExisting(join(home, STATE));
  if (!existing) return undefined;
  const state = parse(existing.text, STATE);
  if (!Array.isArray(state.features) || !state.features.every(name => ALL.includes(name))) {
    throw new Error(`${join(home, STATE)} does not hold a known feature list; fix or delete it`);
  }
  return state.features;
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

const gemini = "antigravity-acp-provider";

function configureOmp(before, managed, gpt, features) {
  const config = merge(before, managed);
  const disabled = config.disabledProviders ?? [];
  if (!Array.isArray(disabled) || disabled.some(id => typeof id !== "string")) throw new Error("Expected a list of disabledProviders");
  const gptOff = gpt === undefined ? disabled.includes(codex) : gpt === "off";
  if (gpt !== undefined) {
    config.disabledProviders = gptOff ? [...new Set([...disabled, codex])] : disabled.filter(id => id !== codex);
  }
  if (!features.includes("roles")) return config;
  const { modelRoles, task, retry: { fallbackChains: chains }, compaction: { modelThresholds: thresholds } } = config;
  // Retire only the exact values installed by the earlier harness. Custom entries are not ours.
  if (task.agentModelOverrides.reviewer === "@review") delete task.agentModelOverrides.reviewer;
  const sol = "openai-codex/gpt-6.2-sol", astra = "openai-codex/gpt-6.2-astra";
  if (thresholds[sol] === "f380000") delete thresholds[sol];
  if (thresholds[astra] === "f400000") delete thresholds[astra];
  if (Bun.deepEquals(chains[astra], ["anthropic/claude-opus-5-5", "antigravity-acp-provider/gemini-4-neon"], true)) delete chains[astra];
  // Codex off, or no Gemini route: no managed role, chain or per-call pin may name that provider.
  const off = [...(gptOff ? [codex] : []), ...(features.includes("gemini") ? [] : [gemini])];
  if (!off.length) return config;
  const dropped = model => off.includes(model.split("/", 1)[0]);

  for (const [role, value] of Object.entries(managed.modelRoles)) {
    const routes = value.split(",").map(item => item.trim()).filter(item => !dropped(item));
    if (!routes.length) {
      throw new Error(`No candidate for modelRoles.${role} without ${off.join(" and ")}; keep one of them or edit omp/config.yml`);
    }
    modelRoles[role] = routes.join(", ");
  }
  task.perCallModelAllow = task.perCallModelAllow.filter(item => !dropped(item));
  for (const [key, chain] of Object.entries(managed.retry.fallbackChains)) {
    if (dropped(key)) delete chains[key];
    else {
      const primary = modelRoles[key]?.split(",", 1)[0].replace(/:[a-z]+$/, "");
      chains[key] = chain.filter(item => !dropped(item) && item !== primary);
    }
  }
  for (const key of Object.keys(managed.compaction.modelThresholds)) if (dropped(key)) delete thresholds[key];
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

// Gemini-pinned profiles the harness has shipped. Without the Gemini route only these exact entries are retired.
const geminiProfiles = [
  { id: "review", name: "Review", provider: "omp-review", model: "antigravity-acp-provider/gemini-4-neon", thinkingOptionId: "high" },
  { id: "review", name: "Review", provider: "omp-review", model: "antigravity-acp-provider/gemini-helium", thinkingOptionId: "xhigh" },
];

function configurePaseo(before, managed, config, home, features) {
  if (before?.daemon?.tools?.enabled === false) throw new Error("Paseo daemon.tools.enabled is false; enable agent tools explicitly first");
  const providers = managed.agents.providers;
  const old = before?.agents?.providers ?? {};
  const lead = providers["omp-lead"], ordinary = providers.omp, review = providers["omp-review"];
  if (process.platform === "win32" || typeof process.execve !== "function") {
    throw new Error("Paseo reviews require Bun 1.4.4 on Unix; use --only omp for a standalone install");
  }
  review.command = [process.execPath, join(home, ".omp/agent/paseo-review.mjs")];
  const withGemini = features.includes("gemini");
  const shipped = managed.daemon.agentProfiles;
  // Without Gemini no single profile can review both GPT and Claude work, and Carbon is unavailable.
  const geminiOnly = new Set(["review", "second-opinion"]);
  const retired = withGemini ? [] : [
    ...geminiProfiles.map(profile => ({ ...profile, notes: shipped.find(p => p.id === "review").notes })),
    shipped.find(p => p.id === "second-opinion"),
  ];
  const profiles = managed.daemon.agentProfiles = withGemini ? shipped : shipped.filter(p => !geminiOnly.has(p.id));
  if (!withGemini) {
    // The notes must not send a Claude plan to the review profile that is left out.
    profiles.find(p => p.id === "plan").notes = "Plan and coordinate. For an independent Claude plan check use a native GPT reviewer.";
    profiles.find(p => p.id === "plan-review").notes = "Read-only design check for GPT or Gemini plans. Never for a Claude author.";
  }
  for (const profile of profiles) {
    if (profile.model.startsWith("@")) Object.assign(profile, primary(config, profile.model.slice(1)));
  }
  if (review.paseoTools.enabled !== false) throw new Error("Paseo reviews must run with host tools off");
  if (withGemini) {
    // A single shared review profile is safe only as an exact Helium pin, never Astra for GPT-authored work.
    const reviewer = profiles.find(p => p.id === "review");
    if (reviewer?.provider !== "omp-review" || reviewer.model !== "antigravity-acp-provider/gemini-helium" ||
        reviewer.thinkingOptionId !== "xhigh" || !Bun.deepEquals(primary(config, "review"), primary(config, "review_claude"), true)) {
      throw new Error("Paseo review and both diff review roles must pin Helium xhigh");
    }
  } else if (profiles.some(p => p.model.startsWith(`${gemini}/`))) {
    throw new Error("Without the Gemini route no Paseo profile may pin a Gemini model");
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
  result.daemon.agentProfiles = result.daemon.agentProfiles.filter(p =>
    ![previousRoutine, ...retired].some(old => Bun.deepEquals(p, old, true)));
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

const selects = (file, features) => file.features.some(feature => features.includes(feature));

/** The managed values of a shared file that belong to the selected features. */
function managedFor(file, source, features) {
  const managed = parse(source, file.source);
  if (file.target === OMP_CONFIG) {
    if (!features.includes("roles")) for (const key of Object.keys(managed)) if (key !== "extendedContext") delete managed[key];
    if (!features.includes("extended-context")) delete managed.extendedContext;
  } else if (file.target === PASEO_CONFIG) {
    if (!features.includes("paseo-profiles")) {
      delete managed.daemon;
      delete managed.pluginsEnabled;
      delete managed.agents.providers;
    }
    if (!features.includes("paseo-skills")) delete managed.agents.skills;
  }
  return managed;
}

async function installedPolicy(home, features) {
  // Do not publish profiles against an older launcher, unguarded extension or stale role list.
  let policy;
  for (const file of FILES) {
    if (!selects(file, features) || (file.target !== OMP_CONFIG && !file.target.startsWith(".omp/agent/extensions/") &&
        !["omp/review.yml", "omp/paseo-review.mjs", "omp/antigravity-acp-provider/config.json"].includes(file.source))) continue;
    const installed = await readExisting(join(home, file.target));
    const source = await readFile(join(repo, file.source), "utf8");
    if (installed && file.how === "merge") {
      const current = parse(installed.text, file.target);
      const managed = managedFor(file, source, features);
      const expected = file.target === OMP_CONFIG ? configureOmp(current, managed, undefined, features) : merge(current, managed);
      if (Bun.deepEquals(current, expected, true)) {
        if (file.target === OMP_CONFIG) policy = current;
        continue;
      }
    } else if (installed?.text === source) continue;
    throw new Error(`Missing or stale ${file.target}; install both parts together`);
  }
  return policy;
}

// Bun applies one patch per package version: refuse to overwrite or strand a registration the harness did not make.
function checkPluginManifest(before, target) {
  for (const key of ["dependencies", "patchedDependencies"]) {
    if (Object.hasOwn(before, key) && !isMapping(before[key])) throw new Error(`Expected a JSON object at ${key} in ${target}`);
  }
  for (const [key, value] of Object.entries(before.patchedDependencies ?? {})) {
    if (key === PATCH_KEY && value !== PATCH_REF) {
      throw new Error(`A different patch is registered for ${PATCH_KEY} in ${target}; merge it into ${PATCH_REF} or remove that registration first`);
    }
    if (key !== PATCH_KEY && key.startsWith(`${ACP}@`)) {
      throw new Error(`A patch is registered for ${key} in ${target}; port it to ${PATCH_KEY} or remove that registration first`);
    }
  }
}

// Drop the registration of an earlier harness patch. The file it names must be the published one: another patch
// under the same name, or a missing file, stays registered and is refused by checkPluginManifest.
async function withoutRetiredPatches(before, target) {
  if (!isMapping(before.patchedDependencies)) return before;
  const patchedDependencies = { ...before.patchedDependencies };
  for (const [version, sha256] of Object.entries(RETIRED_PATCHES)) {
    const key = `${ACP}@${version}`;
    if (patchedDependencies[key] !== `patches/${key}.patch`) continue;
    const patch = await readExisting(join(dirname(target), "patches", `${key}.patch`));
    if (patch && createHash("sha256").update(patch.text).digest("hex") === sha256) delete patchedDependencies[key];
  }
  return { ...before, patchedDependencies };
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
  const source = file.text ?? await readFile(join(repo, ...file.source.split("/")), "utf8");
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
    const { features } = state;
    const managed = managedFor(file, source, features);
    const before = existing ? parse(existing.text, target) : undefined;
    // Decide on the guarded read: the file may have changed since the probe.
    if (file.needsEntry && !isMapping(entryAt(before, file.needsEntry))) return { ...file, action: "skip" };
    let merged;
    if (file.target === OMP_CONFIG) {
      merged = configureOmp(before, managed, state.gpt, features);
      state.config = merged;
    } else if (file.target === PASEO_CONFIG && features.includes("paseo-profiles")) {
      merged = configurePaseo(before, managed, state.config ?? await installedPolicy(home, features), home, features);
    } else {
      const current = file.target === PLUGINS && before ? await withoutRetiredPatches(before, target) : before;
      if (file.target === PLUGINS && before) checkPluginManifest(current, target);
      merged = merge(current, managed);
    }
    // Preserve comments for a new file only when no feature, subscription or launch setting was rendered.
    content = !before && Bun.deepEquals(merged, parse(source, file.source), true) ? source : serialize(merged, file.target);
    // Compare values, not text: a file that already holds every managed key keeps its comments and layout.
    unchanged = before !== undefined && Bun.deepEquals(before, merged, true);
  } else {
    content = file.how === "replace" ? source : withBlock(existing?.text, source);
    unchanged = existing?.text === content;
  }
  const action = !existing ? "create" : unchanged ? "same" : file.how;
  // Anyone else who can write a managed file can change what OMP loads.
  const warning = existing && existing.mode & 0o022 ? "writable by group or others; limit writes to its owner" : undefined;
  return { ...file, action, path: target, content, existed: Boolean(existing), mode: existing?.mode ?? 0o600, warning };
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

const LABELS = { omp: "OMP", paseo: "Paseo", [ACP]: ACP };
const USAGE_PLUGIN = "paseo plugin install https://github.com/mud-the-developer/paseo-omp-usage.git --ref b23bdb07071dcee78abc32961ee1bc11d4419e96";
const semver = text => text?.match(/\b(\d+)\.(\d+)\.(\d+)\b/)?.slice(1).map(Number);
const older = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/**
 * Compares a component's reported version with the supported range in package.json.
 * `found` is undefined when the component is missing and null when it gave no answer.
 */
export function versionStatus(component, found) {
  const { min, max, install } = SUPPORTED[component];
  const range = min === max ? min : `${min} to ${max}`;
  const label = LABELS[component];
  const version = semver(found);
  const status = found === undefined ? "missing" : !version ? "unreadable" :
    older(version, semver(min)) < 0 ? "below" : older(version, semver(max)) > 0 ? "above" : "ok";
  const shown = status === "missing" ? "is not installed" : status === "unreadable" ? "reported no readable version" :
    `${version.join(".")} is ${status === "ok" ? "within" : "outside"} the supported range`;
  return { component, status, message: `${label} ${shown} (supported: ${range}); install it with: ${install}` };
}

function commandVersion(command) {
  const path = Bun.which(command);
  if (!path) return undefined;
  try {
    const result = Bun.spawnSync([path, "--version"], { stdout: "pipe", stderr: "pipe", timeout: 15_000 });
    return result.exitCode === 0 ? result.stdout.toString() : null;
  } catch {
    return null;
  }
}

const pluginsInstall = home => SUPPORTED[ACP].install.replace(`"$HOME/.omp/plugins"`, () =>
  home === homedir() ? `"$HOME/.omp/plugins"` : JSON.stringify(join(home, ".omp/plugins")));

// What Bun installed: version undefined when the adapter is absent, null when its manifest is unreadable.
async function adapterState(home) {
  const root = join(home, ".omp/plugins/node_modules", ACP);
  let version;
  try {
    version = JSON.parse(await readFile(join(root, "package.json"), "utf8")).version ?? null;
  } catch (error) {
    if (error.code === "ENOENT") return {};
    return { version: null };
  }
  let models = "";
  let pinned = false;
  try {
    models = await readFile(join(root, "extension/runtime/models.ts"), "utf8");
    pinned = adapterDigest(join(root, "extension")) === adapterPin;
  } catch {}
  return { version, patched: models.includes(HELIUM_LIMITS), pinned };
}

// Paseo 0.22.1 answers `provider ls --json` with [{ provider, status, ... }] from the running daemon.
function providerProblems(home) {
  const path = Bun.which("paseo");
  if (!path) return { note: "paseo is not on PATH; provider check skipped" };
  let result;
  try {
    result = Bun.spawnSync([path, "provider", "ls", "--json", "--home", join(home, ".paseo")], { stdout: "pipe", stderr: "pipe", timeout: 30_000 });
  } catch {
    return { note: "paseo provider ls did not run; provider check skipped" };
  }
  if (result.exitCode !== 0) return { note: "Paseo daemon not reachable; provider check skipped" };
  let listed;
  try {
    listed = JSON.parse(result.stdout.toString());
  } catch {}
  if (!Array.isArray(listed)) return { problems: ["paseo provider ls --json gave no provider list"] };
  return {
    problems: ["omp", "omp-lead", "omp-review"].flatMap(id => {
      const status = listed.find(entry => entry?.provider === id)?.status;
      return status === "available" ? [] : [`Paseo provider ${id} is ${status ?? "missing"}; run \`paseo reload\` and audit again`];
    }),
  };
}

async function main() {
  const { apply, audit, only, home, gpt, features: chosen, without } = parseArgs(process.argv.slice(2));
  let features;
  try {
    features = resolveFeatures(chosen ?? await rememberedFeatures(home) ?? ALL, without);
  } catch (error) {
    fail(error.message);
  }
  const state = { gpt, features };
  const files = [
    ...FILES.filter(file => (only === undefined || file.part === only) && selects(file, features)),
    // A later run without --features uses this selection, like the Codex switch.
    { target: STATE, how: "replace", text: `${JSON.stringify({ version: 1, features }, null, 2)}\n` },
  ];
  const parts = new Set(files.map(file => file.part));
  const geminiFiles = files.some(file => file.target === PLUGINS);
  // Read before writing: a component outside the supported range is reported first.
  const versions = [];
  if (parts.has("omp")) versions.push(versionStatus("omp", commandVersion("omp")));
  if (parts.has("paseo")) versions.push(versionStatus("paseo", commandVersion("paseo")));
  const adapter = geminiFiles ? await adapterState(home) : undefined;
  if (adapter?.version !== undefined) versions.push(versionStatus(ACP, adapter.version));

  const planned = [];
  for (const file of files) {
    try {
      planned.push(await planFile(file, home, state));
    } catch (error) {
      // Plan everything before writing anything, so one bad file leaves the rest untouched.
      fail(error.message);
    }
  }

  console.log(`${audit ? "AUDIT" : apply ? "APPLY" : "DRY-RUN"}  home=${home}  features=${features.join(",")}`);
  for (const file of planned) {
    const note = file.action === "skip" ? `  (${file.skipNote})` : file.warning ? `  (warning: ${file.warning})` : "";
    console.log(`  ${file.action.padEnd(8)}${file.target}${note}`);
  }
  // The installer pins and patches the adapter itself, so only OMP and Paseo stop an install.
  // A missing Paseo leaves its part skipped until its configuration exists.
  const blocking = versions.filter(v => v.status !== "ok" && v.component !== ACP && !(v.component === "paseo" && v.status === "missing"));
  for (const v of versions.filter(v => v.status !== "ok")) {
    console.log(`warning: ${v.message}`);
    if (v.component === ACP) console.log(`         The review launcher is pinned to ${ACP_VERSION} with the harness patch; Gemini reviews fail until it is installed.`);
  }
  const problems = blocking.map(v => v.message);
  if (geminiFiles) {
    if (!adapter.patched || adapter.version !== ACP_VERSION) {
      const found = adapter.version === undefined ? "is not installed"
        : adapter.version === null ? "has an unreadable manifest"
        : adapter.version !== ACP_VERSION ? `${adapter.version} is installed, not ${ACP_VERSION}`
        : `${ACP_VERSION} lacks the gemini-helium limits`;
      const notice = `ACP patch not applied: ${ACP} ${found}. With OMP closed, run: ${pluginsInstall(home)}`;
      if (audit) problems.push(notice);
      else console.log(`note: ${notice}`);
    } else if (!adapter.pinned) {
      const notice = `the installed ${ACP} differs from the review launcher's pin; Gemini reviews will be refused. Reinstall it with OMP closed: ${pluginsInstall(home)}`;
      if (audit) problems.push(notice);
      else console.log(`warning: ${notice}`);
    }
  }
  const paseoFile = planned.find(file => file.target === PASEO_CONFIG);
  if (audit && features.includes("paseo-profiles") && paseoFile && paseoFile.action !== "skip") {
    const providers = providerProblems(home);
    if (providers.note) console.log(`note: ${providers.note}`);
    problems.push(...providers.problems ?? []);
  }
  const writes = planned.filter(file => !["same", "skip"].includes(file.action));
  if (audit) {
    if (writes.length) problems.unshift(`${writes.length} managed file(s) differ`);
    if (problems.length) fail(problems.join("\n       "));
  }
  if (apply && blocking.length) fail(`${blocking.map(v => v.message).join("\n       ")}\nNothing was written; install the pinned versions and run this again.`);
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
  // Printed first, so the path is known even when a copy or a write fails.
  console.log(`Backup and recovery manifest: ${backup}`);
  try {
    await mkdir(backup, { recursive: true, mode: 0o700 });
    for (const file of writes.filter(entry => entry.existed)) {
      const saved = join(backup, ...file.target.split("/"));
      await mkdir(dirname(saved), { recursive: true, mode: 0o700 });
      await copyFile(file.path, saved);
      await chmod(saved, file.mode);
    }
    // A plan, not a success log: a later write can fail. It lists paths only, never settings.
    const manifest = writes.map(file => ({
      path: file.target,
      action: !file.existed ? "create" : file.content === undefined ? "delete" : "replace",
      undo: file.existed ? "restore the saved copy" : "check, then delete the new file",
    }));
    await writeFile(join(backup, "manifest.json"), `${JSON.stringify({ version: 1, planned: manifest }, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  } catch (error) {
    fail(`could not write the backup, so nothing was installed: ${error.message}`);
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
  if (geminiFiles && (writes.some(file => file.target.startsWith(".omp/plugins/")) || !adapter.patched || !adapter.pinned)) {
    console.log(`Close OMP, then install the patched Antigravity adapter: ${pluginsInstall(home)}`);
  }
  if (writes.some(file => file.part === "paseo")) {
    console.log("Run `paseo reload`, then `bun scripts/install.mjs --audit`. The usage plugin is optional:");
    console.log(`  ${USAGE_PLUGIN}`);
  }
}

if (import.meta.main) await main();
