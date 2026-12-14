import assert from "node:assert/strict";
import { beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import harnessExtension from "../omp/extensions/model-harness.ts";

const rulesPath = resolve(import.meta.dir, "..", "omp", "model-harness.json");
const rules = await Bun.file(rulesPath).json();

let handler;
harnessExtension({
  on(event, registered) {
    if (event === "before_agent_start") handler = registered;
  },
});

const run = (systemPrompt, provider, id) => handler({ systemPrompt }, { model: { provider, id } });
const blockOf = id => {
  const profile = rules.profiles.find(candidate => candidate.id === id);
  return `## ${profile.heading}\n${profile.rules.map(rule => `- ${rule}`).join("\n")}`;
};

beforeEach(() => {
  process.env.MODEL_HARNESS_PATH = rulesPath;
});

test("the rules file is well formed", () => {
  expect(rules.version).toBe(1);
  const ids = rules.profiles.map(profile => profile.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const profile of rules.profiles) {
    expect(profile.match.providers.length, profile.id).toBeGreaterThan(0);
    expect(profile.match.models.length, profile.id).toBeGreaterThan(0);
    expect(profile.rules.length, profile.id).toBeGreaterThan(0);
    expect(profile.rules.every(rule => typeof rule === "string" && rule.trim() === rule && rule.length > 0), profile.id).toBe(true);
  }
});

test("a matching model gets its family's heading and rules, and nothing else", async () => {
  const base = ["base"];
  expect(await run(base, "openai-codex", "gpt-6.3-astra")).toEqual({ systemPrompt: ["base", blockOf("codex-astra")] });
  for (const id of ["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]) {
    expect(await run(base, "anthropic", id), id).toEqual({ systemPrompt: ["base", blockOf("claude")] });
  }
  for (const id of ["gemini-4-neon", "gemini-4-hydrogen", "gemini-4-carbon"]) {
    expect(await run(base, "antigravity-acp-provider", id), id).toEqual({ systemPrompt: ["base", blockOf("gemini")] });
  }
  expect(base).toEqual(["base"]);
});

test("the provider decides too: Claude served through Antigravity gets the Claude rules", async () => {
  expect(await run(["base"], "antigravity-acp-provider", "claude-opus-5-5")).toEqual({
    systemPrompt: ["base", blockOf("claude")],
  });
  expect(await run(["base"], "anthropic", "gemini-4-neon")).toBeUndefined();
});

test("a string prompt is extended, and a block that is already there is not added twice", async () => {
  const extended = await run("base", "anthropic", "claude-fable-5-2");
  expect(extended).toEqual({ systemPrompt: `base\n\n${blockOf("claude")}` });
  expect(await run(extended.systemPrompt, "anthropic", "claude-fable-5-2")).toBeUndefined();
  expect(await run(["base", blockOf("claude")], "anthropic", "claude-fable-5-2")).toBeUndefined();
});

test("models without a profile are left alone", async () => {
  for (const id of ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-sol", "gpt-6-astra", "gpt-6-luna"]) {
    expect(await run(["base"], "openai-codex", id), id).toBeUndefined();
  }
  expect(await run(["base"], "custom", "unknown-model")).toBeUndefined();
  expect(await run(["base"], undefined, undefined)).toBeUndefined();
});

test("a missing or broken rules file disables the harness instead of failing the session", async () => {
  const directory = await mkdtemp(join(tmpdir(), "omp-paseo-harness-"));
  try {
    process.env.MODEL_HARNESS_PATH = join(directory, "absent.json");
    expect(await run(["base"], "anthropic", "claude-fable-5-2")).toBeUndefined();

    const broken = join(directory, "broken.json");
    await writeFile(broken, "{ not json");
    process.env.MODEL_HARNESS_PATH = broken;
    expect(await run(["base"], "anthropic", "claude-fable-5-2")).toBeUndefined();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("skill reads reuse only identical visible text on this branch; changed, raw and post-summary reads stay complete", async () => {
  const { default: register } = await import("../omp/extensions/model-harness.ts");
  const hooks = {};
  register({ on(name, handler) { hooks[name] = handler; } });
  const entries = new Map();
  let leaf;
  const append = entry => {
    leaf = { ...entry, parentId: leaf?.id, id: String(entries.size) };
    entries.set(leaf.id, leaf);
  };
  const ctx = {
    agent: { kind: "main" },
    sessionManager: { getLeafEntry: () => leaf, getEntry: id => entries.get(id) },
  };
  const read = (body, path = "skill://example") => ({
    toolName: "read", input: { path }, isError: false,
    details: { displayContent: { text: body, startLine: 1 } },
    content: [{ type: "text", text: `[Skill file: /skills/example/SKILL.md]\n${body}` }],
  });
  const remember = result => append({ type: "message", message: { ...result, role: "toolResult" } });
  const original = read("Use the first release.");
  const update = read("Use the second release.");
  assert.equal(hooks.tool_result(original, ctx), undefined);
  remember(original);
  const fork = leaf;
  append({ type: "custom" });
  assert.match(hooks.tool_result(original, ctx).content[0].text, /skill:\/\/example:raw/);
  const third = read("Use the first release.");
  third.content[0].text += "\n\n[Repeated read notice 3]";
  assert.match(hooks.tool_result(third, ctx).content[0].text, /unchanged/);
  assert.equal(hooks.tool_result(read("Use the first"), ctx), undefined);
  assert.equal(hooks.tool_result(update, ctx), undefined);
  assert.equal(hooks.tool_result({ ...original, isError: true }, ctx), undefined);
  assert.equal(hooks.tool_result(read("Use the first release.", "skill://example:raw"), ctx), undefined);
  assert.equal(hooks.tool_result(original, { ...ctx, agent: { kind: "sub" } }), undefined);
  remember(update);
  assert.equal(hooks.tool_result(original, ctx), undefined, "reverting a skill must show the restored rules");
  leaf = fork;
  assert.equal(hooks.tool_result(update, ctx), undefined, "a sibling branch is not context");
  for (const type of ["compaction", "branch_summary"]) {
    leaf = fork;
    append({ type });
    assert.equal(hooks.tool_result(original, ctx), undefined);
  }
});
