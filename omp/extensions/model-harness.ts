import type { ExtensionAPI, ExtensionContext, ToolResultEvent, ToolResultEventResult } from "@oh-my-pi/pi-coding-agent";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

interface HarnessProfile {
  id: string;
  match: { providers: string[]; models: string[] };
  heading?: string;
  rules: string[];
}

interface HarnessConfig {
  version: 1;
  profiles: HarnessProfile[];
}

function mapping(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonempty(value: unknown): value is string {
  return typeof value === "string" && !!value.trim();
}

// scripts/install.mjs copies the rules file without checking it, so validate it here.
// Report only field locations, never JSON snippets, IDs, or rule text.
function invalidField(config: unknown): string | undefined {
  if (!mapping(config) || config.version !== 1) return "expected version 1";
  if (!Array.isArray(config.profiles) || !config.profiles.length) return "expected non-empty profiles array";
  const seen = new Set<string>();
  for (const [i, profile] of config.profiles.entries()) {
    const field = `profiles[${i}]`;
    if (!mapping(profile)) return `expected object at ${field}`;
    if (!nonempty(profile.id) || seen.has(profile.id)) return `expected unique non-empty ${field}.id`;
    seen.add(profile.id);
    if (!mapping(profile.match)) return `expected object at ${field}.match`;
    for (const key of ["providers", "models"]) {
      const patterns = profile.match[key];
      if (!Array.isArray(patterns) || !patterns.length || !patterns.every(nonempty)) {
        return `expected non-empty string array at ${field}.match.${key}`;
      }
    }
    if (!Array.isArray(profile.rules) || !profile.rules.length || !profile.rules.every(nonempty)) {
      return `expected non-empty string array at ${field}.rules`;
    }
    if (profile.heading !== undefined && !nonempty(profile.heading)) return `expected non-empty ${field}.heading`;
    if (profile.sources !== undefined && (!Array.isArray(profile.sources) || !profile.sources.every(nonempty))) {
      return `expected string array at ${field}.sources`;
    }
  }
}

function resolveRulesPath(): string {
  const override = process.env.MODEL_HARNESS_PATH?.trim();
  if (override) return path.resolve(override);
  const home = process.env.HOME?.trim() || os.homedir();
  return path.join(home, ".agents", "model-harness.json");
}

type Rules = { config: HarnessConfig } | { error: string };
let cache: { path: string; stat: fs.Stats; rules: Rules } | undefined;

function loadConfig(file: string): Rules {
  let stat: fs.Stats;
  let raw: string;
  try {
    stat = fs.statSync(file);
    if (!stat.isFile()) return { error: "not a regular file" };
    if (cache?.path === file && cache.stat.ino === stat.ino && cache.stat.mtimeMs === stat.mtimeMs &&
        cache.stat.ctimeMs === stat.ctimeMs && cache.stat.size === stat.size) return cache.rules;
    raw = fs.readFileSync(file, "utf8");
  } catch (error) {
    return { error: (error as NodeJS.ErrnoException).code === "ENOENT" ? "file not found" : "cannot read file" };
  }
  let rules: Rules;
  try {
    const config = JSON.parse(raw.replace(/^\uFEFF/, ""));
    const error = invalidField(config);
    rules = error ? { error } : { config };
  } catch {
    rules = { error: "invalid JSON" };
  }
  cache = { path: file, stat, rules };
  return rules;
}

function matchesPattern(value: string, pattern: string): boolean {
  const v = value.toLowerCase();
  const p = pattern.toLowerCase();
  // Literal fragments avoid backtracking on user-supplied wildcard sequences.
  if (!p.includes("*")) return v === p;
  const parts = p.split("*");
  const last = parts.length - 1;
  if (!v.startsWith(parts[0]) || !v.endsWith(parts[last])) return false;
  let offset = parts[0].length;
  for (let i = 1; i < last; i++) {
    offset = v.indexOf(parts[i], offset);
    if (offset < 0) return false;
    offset += parts[i].length;
  }
  return offset <= v.length - parts[last].length;
}

function formatBlock(profile: HarnessProfile): string {
  const rules = profile.rules;
  const heading = profile.heading?.trim() || `Model Harness (${profile.id})`;
  return `## ${heading}\n${rules.map(rule => `- ${rule.trim()}`).join("\n")}`;
}

// After repeated reads OMP appends a changing loop warning. The display body
// excludes that warning; require it to be present verbatim in the model text.
function displayedSkill(text: string, details: unknown) {
  if (!details || typeof details !== "object" || !("displayContent" in details)) return;
  const display = details.displayContent;
  if (!display || typeof display !== "object" || !("text" in display)) return;
  const start = text.indexOf("\n") + 1;
  if (typeof display.text !== "string" || !text.startsWith(display.text, start)) return;
  const end = start + display.text.length;
  if (end === text.length || /^\n\n\[Repeated read notice \d+\]$/.test(text.slice(end))) return display.text;
}

// OMP's read supersession skips skill:// URLs. Never cache a skill across
// sessions or rely on mtime: compare what read just returned to the live branch.
function reuseSkill(event: ToolResultEvent, ctx: ExtensionContext): ToolResultEventResult | undefined {
  if (event.toolName !== "read" || event.isError || ctx.agent.kind !== "main" ||
      typeof event.input.path !== "string" || !/^skill:\/\/[\w.-]+$/.test(event.input.path) ||
      event.content.length !== 1 || event.content[0].type !== "text") return;
  const text = event.content[0].text;
  if (!text.startsWith("[Skill file: ") || !text.includes("]\n")) return;
  const header = text.slice(0, text.indexOf("\n") + 1);
  const session = ctx.sessionManager;
  let entry = session.getLeafEntry();
  // A miss costs one full read. Never look behind a summary or through a fork.
  // Journal-only custom entries consume no model context. Keep the 128-entry
  // context horizon and a hard traversal bound even for metadata-heavy branches.
  let visible = 0;
  for (let n = 0; entry && n < 256 && visible < 128; n++) {
    if (entry.type !== "custom") visible++;
    if (entry.type === "compaction" || entry.type === "branch_summary") return;
    const msg = entry.type === "message" ? entry.message : undefined;
    if (msg?.role === "toolResult" && msg.toolName === "read" && !msg.isError &&
        msg.content.length === 1 && msg.content[0].type === "text") {
      const prior = msg.content[0].text;
      if (prior.startsWith(header)) {
        if (prior !== text) {
          const body = displayedSkill(text, event.details);
          if (!body || displayedSkill(prior, msg.details) !== body) return;
        }
        return { content: [{ type: "text", text: `${event.input.path} unchanged. Reuse the earlier skill text; read ${event.input.path}:raw if it is no longer visible.` }] };
      }
    }
    entry = entry.parentId ? session.getEntry(entry.parentId) : undefined;
  }
}

export default function (pi: ExtensionAPI) {
  let lastWarning: string | undefined;
  pi.on("tool_result", reuseSkill);
  pi.on("before_agent_start", (event, ctx) => {
    const file = resolveRulesPath();
    const rules = loadConfig(file);
    let warning: string | undefined;
    let profile: HarnessProfile | undefined;
    const model = ctx.model;
    if ("error" in rules) {
      warning = `${rules.error}; no rules applied. Check MODEL_HARNESS_PATH.`;
    } else if (model?.provider && model.id) {
      let first = -1;
      for (const [index, candidate] of rules.config.profiles.entries()) {
        if (!candidate.match.providers.some(p => matchesPattern(model.provider, p)) ||
            !candidate.match.models.some(m => matchesPattern(model.id, m))) continue;
        if (profile) {
          warning = `profiles[${first}] and profiles[${index}] overlap; only the first applies. Put specific rules first.`;
          break;
        }
        first = index;
        profile = candidate;
      }
    }
    if (warning) {
      const location = (file.length > 180 ? `…${file.slice(-179)}` : file).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "?");
      const message = `Model harness (${location}): ${warning}`;
      if (lastWarning !== message) {
        if (ctx.ui && ctx.hasUI !== false) ctx.ui.notify(message, "warning");
        else console.warn(message);
        lastWarning = message;
      }
    } else lastWarning = undefined;
    if (!profile) return;
    const block = formatBlock(profile);
    if (!event.systemPrompt.includes(block)) return { systemPrompt: [...event.systemPrompt, block] };
  });
}
