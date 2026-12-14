import type { ExtensionAPI, ExtensionContext, ToolResultEvent, ToolResultEventResult } from "@oh-my-pi/pi-coding-agent";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

interface HarnessProfile {
  id: string;
  match?: { providers?: string[]; models?: string[] };
  heading?: string;
  rules?: string[];
}

interface HarnessConfig {
  version?: number;
  profiles?: HarnessProfile[];
}

let cachedPath = "";
let cachedMtime = -1;
let cachedConfig: HarnessConfig | null = null;

function resolveRulesPath(): string {
  const override = process.env.MODEL_HARNESS_PATH?.trim();
  if (override) return override;
  const home = process.env.HOME?.trim() || process.env.USERPROFILE?.trim() || os.homedir();
  return path.join(home, ".agents", "model-harness.json");
}

function loadConfig(): HarnessConfig | null {
  const filePath = resolveRulesPath();
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
    if (filePath === cachedPath && stat.mtimeMs === cachedMtime) return cachedConfig;
    const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw);
    cachedPath = filePath;
    cachedMtime = stat.mtimeMs;
    cachedConfig = parsed && typeof parsed === "object" && Array.isArray(parsed.profiles) ? parsed : null;
    return cachedConfig;
  } catch {
    return null;
  }
}

function matchesPattern(value: string, pattern: string): boolean {
  const v = value.toLowerCase();
  const p = pattern.toLowerCase();
  if (!p.includes("*")) return v === p;
  const escaped = p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*");
  return new RegExp(`^${escaped}$`).test(v);
}

function matchProfile(config: HarnessConfig, provider?: string, modelId?: string): HarnessProfile | undefined {
  if (!provider || !modelId || !Array.isArray(config.profiles)) return undefined;
  for (const profile of config.profiles) {
    const providers = profile?.match?.providers;
    const models = profile?.match?.models;
    if (!Array.isArray(providers) || !Array.isArray(models)) continue;
    if (providers.some(p => matchesPattern(provider, p)) && models.some(m => matchesPattern(modelId, m))) {
      return profile;
    }
  }
  return undefined;
}

function formatBlock(profile: HarnessProfile): string {
  const rules = (profile.rules ?? []).filter(r => typeof r === "string" && r.trim().length > 0);
  if (rules.length === 0) return "";
  const heading = profile.heading?.trim() || `Model Harness (${profile.id})`;
  return `## ${heading}\n${rules.map(rule => `- ${rule.trim()}`).join("\n")}`;
}

// After repeated reads OMP appends a changing loop warning. The display body
// excludes that warning; require it to be present verbatim in the model text.
function displayedSkill(text: string, details: unknown) {
  if (!details || typeof details !== "object" || !("displayContent" in details)) return;
  const display = details.displayContent;
  if (!display || typeof display !== "object" || !("text" in display)) return;
  if (typeof display.text === "string" && text.startsWith(display.text, text.indexOf("\n") + 1)) return display.text;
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
  for (let n = 0; entry && n < 128; n++) {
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

function appendRules(prompt: string[], block: string): string[];
function appendRules(prompt: string, block: string): string;
function appendRules(prompt: string | string[], block: string) {
  return Array.isArray(prompt) ? [...prompt, block] : prompt ? `${prompt}\n\n${block}` : block;
}

export default function (pi: ExtensionAPI) {
  pi.on("tool_result", reuseSkill);
  pi.on("before_agent_start", (event, ctx) => {
    const config = loadConfig();
    if (!config) return;
    const model = ctx?.model;
    const profile = matchProfile(config, model?.provider, model?.id);
    if (!profile) return;
    const block = formatBlock(profile);
    if (!block || event.systemPrompt.includes(block)) return;
    return { systemPrompt: appendRules(event.systemPrompt, block) };
  });
}
