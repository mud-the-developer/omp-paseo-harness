// The routing lives in three files that must agree: OMP roles and fallback
// chains, the per-model rules, and the Paseo profiles.
import { expect, test } from "bun:test";
import { join, resolve } from "node:path";
import harnessExtension from "../omp/extensions/model-harness.ts";

const repo = resolve(import.meta.dir, "..");
const config = Bun.YAML.parse(await Bun.file(join(repo, "omp/config.yml")).text());
const paseo = await Bun.file(join(repo, "paseo/config.json")).json();
const roles = config.modelRoles;
const chains = config.retry.fallbackChains;
const profiles = paseo.daemon.agentProfiles;

const LEVEL = /:(auto|off|minimal|low|medium|high|xhigh|max)$/;
const list = value => String(value).split(",").map(part => part.trim());

function parseSelector(selector) {
  const level = selector.match(LEVEL)?.[1];
  const model = selector.replace(LEVEL, "");
  expect(model, selector).toMatch(/^[a-z0-9-]+\/[a-z0-9.-]+$/);
  return { model, level, provider: model.slice(0, model.indexOf("/")) };
}

/** The selectors a role value names, with "@role" followed to its end. */
function resolveSelectors(value, seen = []) {
  return list(value).flatMap(part => {
    if (!part.startsWith("@")) return [part];
    const name = part.slice(1);
    expect(Object.hasOwn(roles, name), `${part} must name a role`).toBe(true);
    expect(seen, `${part} must not loop`).not.toContain(name);
    return resolveSelectors(roles[name], [...seen, name]);
  });
}

const modelKeys = Object.keys(chains).filter(key => !Object.hasOwn(roles, key));
const namedModels = new Set([
  ...Object.values(roles).flatMap(value => resolveSelectors(value)),
  ...modelKeys,
  ...Object.values(chains).flat().flatMap(entry => resolveSelectors(entry)),
  ...profiles.map(profile => profile.model),
].map(selector => parseSelector(selector).model));
const providers = new Set([...namedModels].map(model => model.slice(0, model.indexOf("/"))));

test("every role and alias resolves to at least one model", () => {
  for (const [name, value] of Object.entries(roles)) {
    expect(resolveSelectors(value).length, name).toBeGreaterThan(0);
  }
  for (const value of [...Object.values(config.task.agentModelOverrides), config.prewalk.into]) {
    expect(resolveSelectors(value).length, value).toBeGreaterThan(0);
  }
});

test("a chain never lists its own model, and its entries carry no thinking level", () => {
  for (const key of modelKeys) {
    const own = parseSelector(key).model;
    for (const entry of chains[key]) {
      expect(entry, key).not.toMatch(LEVEL);
      expect(parseSelector(entry).model, key).not.toBe(own);
    }
  }
});

test("a chain keyed by a model reaches every other subscription", () => {
  expect(providers.size).toBeGreaterThan(1);
  for (const key of modelKeys) {
    const reached = new Set([key, ...chains[key]].map(selector => parseSelector(selector).provider));
    expect([...reached].sort(), key).toEqual([...providers].sort());
  }
});

test("a chain key with a thinking level has a plain key beside it for the other levels", () => {
  for (const key of modelKeys.filter(candidate => LEVEL.test(candidate))) {
    expect(Object.hasOwn(chains, parseSelector(key).model), key).toBe(true);
  }
});

test("the Advisor starts in another subscription than the lead, and is never an Antigravity model", () => {
  const lead = parseSelector(roles.default);
  const advisors = resolveSelectors(roles.advisor).map(parseSelector);
  expect(advisors[0].provider).not.toBe(lead.provider);
  // An exhausted Antigravity quota answers with a notice instead of failing, so the Advisor would go silent.
  expect(advisors.map(advisor => advisor.provider)).not.toContain("antigravity-acp-provider");
});

test("every model a session starts on has its own chain", () => {
  // Sol starts subagents only, and those follow their role's next candidate instead.
  const starts = [roles.default, roles.slow, ...profiles.map(profile => `${profile.model}:${profile.thinkingOptionId}`)];
  for (const selector of starts) {
    const { model, level } = parseSelector(selector);
    expect(Object.hasOwn(chains, `${model}:${level}`) || Object.hasOwn(chains, model), selector).toBe(true);
  }
});

test("every model named anywhere gets harness rules", async () => {
  process.env.MODEL_HARNESS_PATH = join(repo, "omp/model-harness.json");
  let handler;
  harnessExtension({ on: (_event, registered) => { handler = registered; } });
  for (const model of namedModels) {
    const [provider, id] = [model.slice(0, model.indexOf("/")), model.slice(model.indexOf("/") + 1)];
    const result = await handler({ systemPrompt: ["base"] }, { model: { provider, id } });
    expect(result?.systemPrompt?.[1], model).toStartWith("## ");
  }
  expect(namedModels.size).toBeGreaterThanOrEqual(8);
});

test("the Paseo profiles are ones the delegation rule can pick from", () => {
  const ids = profiles.map(profile => profile.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const profile of profiles) {
    expect(profile.provider, profile.id).toBe("omp");
    expect(profile.notes?.trim().length, profile.id).toBeGreaterThan(0);
    // The rule sets a mode only when a profile names one; an unattended agent cannot answer prompts.
    expect(profile.modeId, profile.id).toBeUndefined();
  }
  // The rule finds this profile by its notes, not by its id.
  expect(profiles.filter(profile => /routine review/i.test(profile.notes)).map(profile => profile.id)).toEqual([
    "routine-review",
  ]);
});

test("Paseo's default model and thinking option agree with OMP's default role", () => {
  const lead = parseSelector(roles.default);
  const defaults = paseo.agents.providers.omp.additionalModels.filter(model => model.isDefault);
  expect(defaults.map(model => model.id)).toEqual([lead.model]);
  expect(defaults[0].thinkingOptions.filter(option => option.isDefault).map(option => option.id)).toEqual([lead.level]);
});
