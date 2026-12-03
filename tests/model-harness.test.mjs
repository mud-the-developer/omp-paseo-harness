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
    expect(event).toBe("before_agent_start");
    handler = registered;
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
  expect(await run(base, "openai-codex", "gpt-6.2-sol")).toEqual({ systemPrompt: ["base", blockOf("codex-6.2")] });
  expect(await run(base, "openai-codex", "gpt-6.2-astra")).toEqual({ systemPrompt: ["base", blockOf("codex-6.2")] });
  for (const id of ["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]) {
    expect(await run(base, "anthropic", id), id).toEqual({ systemPrompt: ["base", blockOf("claude")] });
  }
  for (const id of ["gemini-4-neon", "gemini-4-hydrogen"]) {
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
  for (const id of ["gpt-6.1-sol", "gpt-6-astra", "gpt-6-luna"]) {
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
