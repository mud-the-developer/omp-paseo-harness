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
const helium = "antigravity-acp-provider/gemini-helium:xhigh";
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
  return model === helium || (model === astra && agent !== "reviewer-claude") ||
    (model === opus && agent !== "reviewer");
}

// Only a per-item declaration describes the work under review. The lead may not have written it.
const reviewerByFamily = new Map([["gpt", astra], ["claude", opus], ["gemini", helium]]);
// Block quotations and quoted manifest keys are evidence, not routing instructions.
// A bare marker (including inline code or a list item) must not downgrade to general review.
const authorField = /(?<![\p{L}\p{N}])authors?[\s*_`]*[:=：–—-][\s*_`]*/giu;
const listItem = /^\s*(?:[-+*]|\d+[.)])\s+/;
// A family token or provider/model selector, not a person's name like Claude Shannon.
const authorFamily = /(?:^|[,;&+]|\band\b)[\s*_`(\[]*(?:[\w.-]+\/)?(?:gpt|claude|gemini)(?=[-:\d]|[\s*_`]*(?:$|[,;.()\]/&+]|\band\b))/iu;
// A standalone plural declaration also covers display names such as "Claude Opus".
// Keep the stricter token boundary for singular attribution and ordinary prose.
const pluralFamily = /(?:^|[,;&+]|\band\b)[\s*_`(\[]*(?:[\w.-]+\/)?(?:gpt|claude|gemini)\b/iu;
function hasDeclaration(text: string, afterHeader = false) {
  if (!afterHeader && !/author/i.test(text)) return false;
  let authorList: "empty" | "items" | "continuation" | undefined = afterHeader ? "continuation" : undefined;
  let pluralList = false;
  for (const line of text.split(/\r\n?|\n/)) {
    if (!line.trim()) continue;
    if (/^\s*>/.test(line)) {
      authorList = undefined;
      continue;
    }
    if (authorList) {
      const item = listItem.exec(line);
      const value = item ? line.slice(item[0].length) : line;
      if (pluralList && pluralFamily.test(value)) return true;
      const family = authorFamily.exec(value);
      // After a complete header, an ordinary instruction can mention a model in prose.
      if (family && (authorList !== "continuation" || family.index === 0)) return true;
      // Only a separate empty field introduces a list of names. Bullets after a
      // complete header can be ordinary instructions mentioning models in prose.
      if (!item) authorList = undefined;
      else if (authorList === "empty") authorList = "items";
    }
    for (const field of line.matchAll(authorField)) {
      const value = line.slice(field.index + field[0].length);
      if (authorFamily.test(value)) return true;
      // Only a standalone field can open a list, not prose ending in "ask the author:".
      const prefix = line.slice(0, field.index).replace(listItem, "");
      if (!/^[\s#*_`]*$/.test(prefix)) continue;
      const plural = /^authors/i.test(field[0]);
      if (!value) {
        authorList = "empty";
        pluralList = plural;
      } else if (plural && (pluralFamily.test(value) || /^[\p{L}\p{N}_-]+\s*$/u.test(value))) return true;
    }
  }
  return authorList === "empty";
}

type Authorship = { kind: "invalid" | "general" } | { kind: "declared"; excluded: Set<string> };
function authorship(task: Task): Authorship {
  const text = task.task ?? "";
  const line = /^Authors:([^\r\n]*)/i.exec(text);
  if (!line) {
    const malformed = /^\s*authors[ \t]*[:=：–—-](?![ \t]*[\[{"'])/i.test(text);
    return { kind: malformed || hasDeclaration(text) ? "invalid" : "general" };
  }
  if (hasDeclaration(text.slice(line[0].length), true)) return { kind: "invalid" };
  const excluded = new Set<string>();
  for (const name of line[1].split(",")) {
    const model = reviewerByFamily.get(name.trim().toLowerCase());
    if (!model || excluded.has(model)) return { kind: "invalid" };
    excluded.add(model);
  }
  return { kind: "declared", excluded };
}

type Availability = boolean | "missing" | "depleted" | "reserve" | "unknown";
function rejection(input: Input, index: number, reason: string): { block: true; reason: string; input?: never } {
  return { block: true, reason: input.tasks ? `Item ${index + 1}: batch rejected; no tasks dispatched. ${reason}` : reason };
}

export async function pinReviews(input: Input, policy: Policy, available: (model: string) => Promise<Availability>,
    notifyGeneral?: (index: number) => void) {
  const tasks = input.tasks ?? [input];
  const pinned = [];
  const checked = tasks.length > 1 ? new Map<string, Availability>() : undefined;
  const sharedDeclaration = hasDeclaration(input.context ?? "");
  let firstGeneral: number | undefined;
  for (const [index, task] of tasks.entries()) {
    const agent = reviewer(task.agent);
    if (!agent) {
      pinned.push(task);
      continue;
    }
    const reject = (reason: string) => rejection(input, index, reason);
    if (agent === "decision-check" && (tasks.length !== 1 || task.steps?.length ||
        !decisionTrigger.test(task.task?.trim() ?? ""))) {
      return reject("Send one decision-check alone with [design-risk], [two-failed-fixes] or [conflicting-diagnoses] and the decision.");
    }
    if (input.tools?.length || task.tools?.length) return reject(`${agent} cannot receive extra tools.`);
    if (task.steps && (task.steps.length ? task.task !== undefined || task.steps.some(step => !step.trim()) : !task.task?.trim())) {
      return reject("Send either a review task or non-empty stages. Independent reviews require a task with Authors: first.");
    }
    const authors = authorship(task);
    if (sharedDeclaration || task.steps?.some(step => hasDeclaration(step)) || authors.kind === "invalid" ||
        (authors.kind === "declared" && agent === "decision-check")) {
      return reject("Put one Authors: gpt,claude,gemini list (actual families only) first in each review task, not in context, steps or advice.");
    }
    // Declarations exclude candidates; they never establish actual author or reviewer provenance.
    const excluded = authors.kind === "declared" ? authors.excluded : undefined;
    if (!excluded && agent !== "decision-check") firstGeneral ??= index;
    if (excluded?.size === reviewerByFamily.size) return reject("All reviewer families contributed. Split the review by author.");
    if (excluded?.has(helium) && !task.model) return reject("Pin a non-author model for Gemini-authored work.");
    if (agent === "plan-review" && !task.model) {
      return reject("Pin a non-author model for plan-review. Recommended: Opus for GPT or Gemini, Helium for Claude (Astra if eligible and Helium unavailable).");
    }
    const role = agent === "reviewer" ? "review" : "review_claude";
    const chain = policy?.modelRoles?.[role];
    if ((agent === "reviewer" || agent === "reviewer-claude") && (typeof chain !== "string" || !chain.trim())) {
      return reject(`Restore modelRoles.${role} in ~/.omp/agent/config.yml.`);
    }
    if (policy.disabledProviders !== undefined && (!Array.isArray(policy.disabledProviders) ||
        !policy.disabledProviders.every(provider => typeof provider === "string" && !!provider && provider.trim() === provider))) {
      return reject("Check disabledProviders in ~/.omp/agent/config.yml.");
    }
    const candidates = agent === "decision-check" ? [carbon] : agent === "plan-review" ? [task.model!] :
      chain.split(",").map(s => s.trim());
    const unavailable = new Set<string>();
    let model;
    for (const candidate of candidates) {
      // An explicit pin (notably for Gemini-authored work) must never be substituted.
      if (task.model !== undefined && task.model !== candidate) continue;
      if (excluded?.has(candidate)) {
        unavailable.add("declared author excluded");
        continue;
      }
      if (!allowed(agent, candidate)) continue;
      if (policy.disabledProviders?.includes(candidate.split("/", 1)[0])) {
        unavailable.add("provider disabled (check disabledProviders)");
        continue;
      }
      let status = checked?.get(candidate);
      if (status === undefined) {
        try {
          status = await available(candidate);
        } catch {
          return reject(`Availability lookup failed for ${candidate}. Check provider status before retrying.`);
        }
        checked?.set(candidate, status);
      }
      if (status === true) {
        model = candidate;
        break;
      }
      if (status === "missing") unavailable.add("model not registered");
      else if (status === "depleted") unavailable.add("quota depleted");
      else if (status === "reserve") unavailable.add("quota at reserve (check retry.usageReservePct)");
      else if (status === false) unavailable.add("candidate unavailable");
      else return reject(`Availability unknown for ${candidate}. Check provider status before retrying.`);
    }
    if (!model) {
      const why = unavailable.size ? [...unavailable].join("; ") : "no allowed candidate matches the role or pin";
      return reject(`No eligible model for ${agent}: ${why}. Check the model pin and ~/.omp/agent/config.yml.`);
    }
    const item = { ...task, model };
    // OMP rejects task + steps even when steps is empty. Never drop actual stages.
    if (item.steps?.length === 0) delete item.steps;
    pinned.push(item);
  }
  if (firstGeneral !== undefined) notifyGeneral?.(firstGeneral);
  return { input: input.tasks ? { ...input, tasks: pinned } : pinned[0] };
}

async function route(input: Input, ctx: ExtensionContext) {
  // Use the managed global roles, not a project's aliases or a bundled runtime's virtual imports.
  const index = (input.tasks ?? [input]).findIndex(task => reviewer(task.agent));
  let policy: Policy;
  try {
    policy = Bun.YAML.parse(await Bun.file(new URL("../config.yml", import.meta.url)).text()) as Policy;
  } catch {
    return rejection(input, index, "Cannot read or parse ~/.omp/agent/config.yml. Restore the managed review settings.");
  }
  const reserve = policy?.retry?.usageReservePct;
  if (!Number.isFinite(reserve) || reserve < 0 || reserve > 100) {
    return rejection(input, index, "Check retry.usageReservePct in ~/.omp/agent/config.yml.");
  }
  let models: readonly { provider: string; id: string; baseUrl: string }[] | undefined;
  return pinReviews(input, policy, async selector => {
    models ??= ctx.models.list();
    const base = selector.replace(/:x?high$/, "");
    const model = models.find(m => `${m.provider}/${m.id}` === base);
    if (!model) return "missing";
    const { state } = await ctx.modelRegistry.authStorage.health.model(model.provider, {
      modelId: model.id, baseUrl: model.baseUrl, reserveFraction: reserve / 100,
    });
    if (state === "depleted" || state === "reserve") return state;
    return state === "healthy" ? true : "unknown";
  }, item => {
    ctx.ui?.notify(`Item ${item + 1} has no Authors: line. Unmarked reviews are general reviews; independence not established.`, "warning");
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

// Paseo passes the resolved provider/model (not a profile id) and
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
    if (decision && ctx.agent.kind !== "main") return rejection(input, 0, "Only the lead can request a decision-check.");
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
