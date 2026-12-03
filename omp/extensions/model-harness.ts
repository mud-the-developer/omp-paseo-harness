// @ts-nocheck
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

export default function (pi: any) {
  pi.on("before_agent_start", async (event: any, ctx: any) => {
    const config = loadConfig();
    if (!config) return;
    const model = ctx?.model;
    const profile = matchProfile(config, model?.provider, model?.id);
    if (!profile) return;
    const block = formatBlock(profile);
    if (!block) return;
    if (Array.isArray(event?.systemPrompt)) {
      if (event.systemPrompt.includes(block)) return;
      return { systemPrompt: [...event.systemPrompt, block] };
    }
    if (typeof event?.systemPrompt === "string") {
      if (event.systemPrompt.includes(block)) return;
      return { systemPrompt: event.systemPrompt ? `${event.systemPrompt}\n\n${block}` : block };
    }
  });
}
