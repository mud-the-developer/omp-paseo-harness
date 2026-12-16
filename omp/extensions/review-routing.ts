// OMP resolves model-keyed retry chains before subagent roles. An exact per-call model,
// unlike a spawn-hook replacement, also disables credential, parent and mid-turn fallback.
import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";

type Task = { agent?: string; model?: string; task?: string; tools?: string[]; steps?: string[] };
type Input = Task & { context?: string; tasks?: Task[] };
type Review = "reviewer" | "reviewer-claude" | "plan-review" | "decision-check";
type Policy = { modelRoles: Record<string, string>; disabledProviders?: string[]; retry: { usageReservePct: number } };

const astra = "openai-codex/gpt-6.3-astra:high";
const opus = "anthropic/claude-opus-5-5:high";
const neon = "antigravity-acp-provider/gemini-4-neon:high";
const carbonModel = "antigravity-acp-provider/gemini-4-carbon";
const carbon = `${carbonModel}:high`;
const decisionMarker = "workbench.decision-check";
const decisionTarget = "workbench.carbon-agent";
const decisionTrigger = /^\[(design-risk|two-failed-fixes|conflicting-diagnoses)\]\s+\S/;

function reviewer(name?: string): Review | undefined {
  const id = name?.trim().toLowerCase();
  return id === "reviewer" || id === "reviewer-claude" || id === "plan-review" || id === "decision-check" ? id : undefined;
}

function allowed(agent: Review, model: string) {
  if (agent === "decision-check") return model === carbon;
  return model === neon || (model === astra && agent !== "reviewer-claude") ||
    (model === opus && agent !== "reviewer");
}

// Only a per-item declaration describes the work under review. The lead may not have written it.
const reviewerByFamily = new Map([["gpt", astra], ["claude", opus], ["gemini", neon]]);
// Outside the reserved first line, a quoted manifest's authors key is not a declaration.
const authorMarker = /(?<![\p{L}\p{N}])authors?[ \t*_`]*[:=-][ \t*_`]*(?:gpt|claude|gemini)(?=[ \t*_`]*(?:$|[,;.)\]]))/imu;
function authorExclusions(input: Input, task: Task) {
  if (authorMarker.test(input.context ?? "") || task.steps?.some(step => authorMarker.test(step))) return null;
  const text = task.task?.trimStart() ?? "";
  const line = /^Authors:([^\r\n]*)/i.exec(text);
  if (!line) return authorMarker.test(text) ? null : undefined;
  if (task.steps || authorMarker.test(text.slice(line[0].length))) return null;
  const excluded = new Set<string>();
  for (const name of line[1].split(",")) {
    const model = reviewerByFamily.get(name.trim().toLowerCase());
    if (!model || excluded.has(model)) return null;
    excluded.add(model);
  }
  return excluded;
}

export async function pinReviews(input: Input, policy: Policy, available: (model: string) => Promise<boolean>) {
  const tasks = input.tasks ?? [input];
  const pinned = [];
  for (const task of tasks) {
    const agent = reviewer(task.agent);
    if (!agent) {
      pinned.push(task);
      continue;
    }
    if (agent === "decision-check" && (tasks.length !== 1 || task.steps !== undefined ||
        !decisionTrigger.test(task.task?.trim() ?? ""))) {
      return { block: true, reason: "Send one decision-check alone with [design-risk], [two-failed-fixes] or [conflicting-diagnoses] and the decision." };
    }
    if (input.tools?.length || task.tools?.length) {
      return { block: true, reason: `${agent} cannot receive extra tools.` };
    }
    const excluded = authorExclusions(input, task);
    if (excluded === null || (excluded && agent === "decision-check")) {
      return { block: true, reason: "Put one Authors: gpt,claude,gemini list (actual families only) first in each review task, not in context, steps or advice." };
    }
    if (excluded?.size === reviewerByFamily.size) {
      return { block: true, reason: "All reviewer families contributed. Split the review by author." };
    }
    if (excluded?.has(neon) && !task.model) {
      return { block: true, reason: "Pin a non-author model for Gemini-authored work." };
    }
    if (agent === "plan-review" && !task.model) {
      return { block: true, reason: "Pin a non-author model for plan-review: Opus for GPT or Gemini, Neon for Claude (Astra if eligible and Neon unavailable)." };
    }
    const candidates = agent === "decision-check" ? [carbon] : agent === "plan-review" ? [task.model!] :
      policy.modelRoles[agent === "reviewer" ? "review" : "review_claude"].split(",").map(s => s.trim());
    let model;
    for (const candidate of candidates) {
      // An explicit pin (notably for Gemini-authored work) must never be substituted.
      if (task.model !== undefined && task.model !== candidate) continue;
      if (excluded?.has(candidate)) continue;
      if (policy.disabledProviders?.includes(candidate.split("/", 1)[0])) continue;
      if (allowed(agent, candidate) && await available(candidate)) {
        model = candidate;
        break;
      }
    }
    if (!model) return { block: true, reason: `No eligible independent model for ${agent}. Do not use the writer as reviewer.` };
    pinned.push({ ...task, model });
  }
  return { input: input.tasks ? { ...input, tasks: pinned } : pinned[0] };
}

async function route(input: Input, ctx: ExtensionContext) {
  // Use the managed global roles, not a project's aliases or a bundled runtime's virtual imports.
  const policy = Bun.YAML.parse(await Bun.file(new URL("../config.yml", import.meta.url)).text()) as Policy;
  const models = ctx.models.list();
  return pinReviews(input, policy, async selector => {
    const base = selector.replace(/:high$/, "");
    const model = models.find(m => `${m.provider}/${m.id}` === base);
    if (!model) return false;
    const { state } = await ctx.modelRegistry.authStorage.health.model(model.provider, {
      modelId: model.id, baseUrl: model.baseUrl, reserveFraction: policy.retry.usageReservePct / 100,
    });
    return state !== "depleted" && state !== "reserve";
  });
}

function isPaseoReview() {
  const overlay = join(homedir(), ".omp/agent/review.yml");
  return process.env.PI_CONFIG_FILES?.split(delimiter).some(file =>
    file === "~/.omp/agent/review.yml" || resolve(file) === overlay);
}

const readTools = new Set(["read", "grep", "glob"]);
const readOnlyReason = "Read-only review: use read, grep or glob. Read git://diff for local changes or pr://<N>/diff for a pull request.";

function restrictReview(pi: ExtensionAPI) {
  pi.on("session_start", () => pi.setActiveTools(pi.getActiveTools().filter(name => readTools.has(name))));
  pi.on("before_agent_start", event => ({ systemPrompt: [...event.systemPrompt, readOnlyReason] }));
  // The active list shapes the prompt. Gate execution too, including tools added after startup.
  pi.on("tool_call", event => {
    if (!readTools.has(event.toolName)) return { block: true, reason: readOnlyReason };
  });
  pi.on("before_subagent_spawn", () => ({ block: true, reason: readOnlyReason }));
}

// Claim synchronously at dispatch, not during preflight. A failed attempt still
// counts. The branch journal survives compaction, extension reload and resume.
function claimDecision(pi: ExtensionAPI, ctx: ExtensionContext) {
  const session = ctx.sessionManager;
  let entry = session.getLeafEntry();
  while (entry) {
    if (entry.type === "custom" && entry.customType === decisionMarker) break;
    const prompt = entry.type === "message" && entry.message.role === "user" && !entry.message.synthetic &&
      !entry.message.steering && !entry.message.parentIrc && entry.message.attribution !== "agent";
    // Direct /skill: invocations are persisted as custom messages, including when steered.
    const skill = entry.type === "custom_message" && entry.customType === "skill-prompt" &&
      entry.attribution === "user" && !(entry.details as { steering?: boolean } | undefined)?.steering;
    if (prompt || skill) {
      pi.appendEntry(decisionMarker);
      return;
    }
    entry = entry.parentId ? session.getEntry(entry.parentId) : undefined;
  }
  return { block: true, reason: "No new user request for a decision-check. Do not retry or resume Carbon." };
}

// Paseo 0.20.1 passes the resolved provider/model (not a profile id) and
// returns the full agentId as tool result details. Never resume that agent.
function isCarbon(selector?: string) {
  return /(?:^|\/)gemini-4-carbon(?:$|:)/i.test(selector?.trim() ?? "");
}

function wasDecisionTarget(ctx: ExtensionContext, id: string) {
  const prefix = id.trim().toLowerCase();
  const session = ctx.sessionManager;
  let entry = session.getLeafEntry();
  while (entry) {
    if (entry.type === "custom" && entry.customType === decisionTarget &&
        typeof entry.data === "string" && entry.data.toLowerCase().startsWith(prefix)) return true;
    entry = entry.parentId ? session.getEntry(entry.parentId) : undefined;
  }
  return false;
}

export default function (pi: ExtensionAPI) {
  if (isPaseoReview()) return restrictReview(pi);
  let decisionCall: string | undefined;
  pi.on("tool_result", event => {
    if (event.toolName !== "create_agent" || event.input.provider !== `omp-review/${carbonModel}`) return;
    const details = event.details;
    if (details && typeof details === "object" && "agentId" in details && typeof details.agentId === "string") {
      pi.appendEntry(decisionTarget, details.agentId);
    }
  });
  pi.on("tool_call", async (event, ctx) => {
    const role = ctx.agent.kind === "sub" && reviewer(ctx.agent.name);
    if (role) {
      // Structured diff reports are submitted through OMP's own yield tool.
      if ((role === "reviewer" || role === "reviewer-claude") && event.toolName === "yield") return;
      if (!readTools.has(event.toolName)) return { block: true, reason: readOnlyReason };
      return;
    }
    if (event.toolName === "create_agent") {
      const { provider, initialPrompt } = event.input as { provider: string; initialPrompt: string };
      if (!isCarbon(provider)) return;
      if (ctx.agent.kind !== "main" || provider !== `omp-review/${carbonModel}` ||
          !initialPrompt?.startsWith("WORKBENCH_WORKER") || !decisionTrigger.test(initialPrompt.slice("WORKBENCH_WORKER".length).trim())) {
        return { block: true, reason: "Only the lead may request Carbon via omp-review. Start with WORKBENCH_WORKER and a decision trigger." };
      }
      return claimDecision(pi, ctx);
    }
    if (event.toolName === "update_agent" || event.toolName === "send_agent_prompt") {
      const { agentId, settings } = event.input as { agentId: string; settings?: { model?: string } };
      if (isCarbon(settings?.model) || (agentId && wasDecisionTarget(ctx, agentId))) {
        return { block: true, reason: "Do not switch to, retry or resume Carbon." };
      }
      return;
    }
    if (event.toolName !== "task") return;
    const input = event.input as Input;
    const tasks = input.tasks ?? [input];
    if (!tasks.some(t => reviewer(t.agent))) return;
    const decision = reviewer(tasks[0]?.agent) === "decision-check";
    if (decision && ctx.agent.kind !== "main") return { block: true, reason: "Only the lead can request a decision-check." };
    const result = await route(input, ctx);
    if (decision && result.input) decisionCall = event.toolCallId;
    return result;
  });
  pi.on("before_subagent_spawn", (event, ctx) => {
    if (ctx.agent.kind === "sub" && reviewer(ctx.agent.name)) return { block: true, reason: readOnlyReason };
    const agent = reviewer(event.agent);
    if (agent !== "decision-check" && event.patterns.some(isCarbon)) {
      return { block: true, reason: "Carbon is reserved for decision-check, not implementation or review." };
    }
    if (!agent) return;
    // Eval and direct API calls can have one exact pattern from a local override without
    // the per-call grant that disables runtime fallback. Only task runs the pinning hook.
    if (event.invocationKind !== "task" || !event.parentToolCallId || event.modelRole ||
        event.patterns.length !== 1 || !allowed(agent, event.patterns[0])) {
      return { block: true, reason: `Use the task tool with one independent model for ${agent}.` };
    }
    if (agent === "decision-check") {
      if (ctx.agent.kind !== "main" || event.parentToolCallId !== decisionCall || event.itemIndex !== 0) {
        return { block: true, reason: "Use a separate, triggered decision-check task." };
      }
      decisionCall = undefined;
      return claimDecision(pi, ctx);
    }
  });
}
