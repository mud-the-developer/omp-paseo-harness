// The routing lives in three files that must agree: OMP roles and fallback
// chains, the per-model rules, and the Paseo profiles.
import assert from "node:assert/strict";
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
  ...profiles.flatMap(profile => resolveSelectors(profile.model)),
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

test("ordinary work and fallback never start the optional decision model", () => {
  const lead = parseSelector(resolveSelectors(roles.default)[0]);
  const advisors = resolveSelectors(roles.advisor).map(parseSelector);
  expect(config.advisor.enabled).toBe(false);
  expect(advisors[0].provider).not.toBe(lead.provider);
  expect(JSON.stringify([roles, chains])).not.toContain("gemini-4-carbon");
  expect(advisors.map(advisor => advisor.provider)).not.toContain("antigravity-acp-provider");
});

test("each unpinned lead or worker has a fallback chain", () => {
  const starts = [roles.default, roles.slow, ...profiles.filter(p => p.provider !== "omp-review").map(p => p.model)]
    .flatMap(value => resolveSelectors(value));
  for (const selector of starts) {
    const { model, level } = parseSelector(selector);
    expect(Object.hasOwn(chains, `${model}:${level}`) || Object.hasOwn(chains, model), selector).toBe(true);
  }
});

test("every model named anywhere gets harness rules", async () => {
  process.env.MODEL_HARNESS_PATH = join(repo, "omp/model-harness.json");
  let handler;
  harnessExtension({ on: (event, registered) => { if (event === "before_agent_start") handler = registered; } });
  for (const model of namedModels) {
    const [provider, id] = [model.slice(0, model.indexOf("/")), model.slice(model.indexOf("/") + 1)];
    const result = await handler({ systemPrompt: ["base"] }, { model: { provider, id } });
    expect(result?.systemPrompt?.[1], model).toStartWith("## ");
  }
  expect(namedModels.has("openai-codex/gpt-6.3-astra")).toBe(true);
});

test("the Paseo profiles are ones the delegation rule can pick from", () => {
  const ids = profiles.map(profile => profile.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const profile of profiles) {
    const reader = ["plan-review", "review", "second-opinion"].includes(profile.id);
    expect(profile.provider, profile.id).toBe(reader ? "omp-review" : profile.id === "plan" ? "omp-lead" : "omp");
    expect(profile.notes?.trim().length, profile.id).toBeGreaterThan(0);
    // The rule sets a mode only when a profile names one; an unattended agent cannot answer prompts.
    expect(profile.modeId, profile.id).toBeUndefined();
  }
  expect(ids).not.toContain("routine-review");
  expect(profiles.filter(p => p.model.includes("carbon")).map(p => p.id)).toEqual(["second-opinion"]);
});

test("the default role can be projected onto a selectable Paseo model and effort", () => {
  const lead = parseSelector(resolveSelectors(roles.default)[0]);
  const menu = paseo.agents.providers.omp.additionalModels;
  expect(menu.find(model => model.id === lead.model)?.thinkingOptions.map(option => option.id)).toContain(lead.level);
});

test('independent reviews exclude declared authors, including fixes and mixed batches', async () => {
  const { pinReviews } = await import('../omp/extensions/review-routing.ts');
  const policy = config;
  const astra = 'openai-codex/gpt-6.3-astra:high';
  const opus = 'anthropic/claude-opus-5-6:high';
  const helium = 'antigravity-acp-provider/gemini-helium:xhigh';
  const route = (tasks, context = 'Check the patch', available = async () => true) =>
    pinReviews({ context, tasks }, policy, available);
  const gpt = { agent: 'reviewer-claude', task: 'Authors: gpt\nInspect the implementation' };
  const claude = { agent: 'reviewer', task: 'Authors: Claude\r\nInspect the fix' };
  const mixed = { ...gpt, task: 'Authors: gpt, claude\nInspect both' };
  const noHelium = async model => model !== helium;
  assert.deepEqual((await route([gpt, claude], undefined, noHelium)).input.tasks,
    [{ ...gpt, model: opus }, { ...claude, model: astra }]);
  assert.equal((await route([mixed])).input.tasks[0].model, helium);
  assert.equal((await route([gpt, mixed], undefined, noHelium)).block, true);
  assert.equal((await route([{ ...gpt, task: claude.task }], undefined, noHelium)).block, true);
  assert.equal((await route([{ ...claude, task: gpt.task }], undefined, noHelium)).block, true);
  const plan = { agent: 'plan-review', task: gpt.task };
  assert.equal((await route([{ ...plan, model: astra }])).block, true);
  assert.equal((await route([{ ...plan, model: opus }])).input.tasks[0].model, opus);
  const gemini = { ...gpt, task: 'Authors: gemini\nInspect' };
  assert.equal((await route([gemini])).block, true);
  assert.equal((await route([{ ...gemini, model: helium }])).block, true);
  assert.equal((await route([{ ...gemini, model: opus }])).input.tasks[0].model, opus);
  const quoted = { ...gpt, task: `${gpt.task}\n> Author: Claude.\n{"authors":"Claude"}` };
  assert.deepEqual((await route([{ ...quoted, steps: [] }], '> Authors: gpt', noHelium)).input.tasks,
    [{ ...quoted, model: opus }]);
  assert.equal((await route([{ ...gpt, steps: ['Inspect another file'] }])).block, true);
  assert.equal((await route([{ ...gpt, task: `${quoted.task}\nAuthors: claude` }])).block, true);
  const stages = { agent: 'reviewer', steps: ['Check inputs', 'Explain risks'] };
  const general = [];
  assert.deepEqual((await pinReviews({ tasks: [gpt, stages] }, policy, async () => true, i => general.push(i))).input.tasks,
    [{ ...gpt, model: helium }, { ...stages, model: helium }]);
  assert.deepEqual(general, [1]);
  for (const steps of [[' '], ['Read', '\n', 'Decide'], ['Inspect', 'Authors: unknown-reviewer']]) {
    assert.equal((await route([{ ...stages, steps }])).block, true);
  }
  assert.equal((await route([gpt], 'Authors:\u00a0gemini')).block, true);
  assert.equal((await route([gpt], 'Authors:\n  - claude')).block, true);
  assert.equal((await route([gpt], 'Authors:\n1) gemini')).block, true);
  assert.equal((await route([{ ...stages, steps: ['Check\nAuthors:\n**gemini**'] }])).block, true);
  for (const marker of [
    '**Authors:**\nclaude', '- Authors:\n  - claude', 'Author:\ngemini', '`Authors:`\nclaude',
    '## Authors:\n- `gemini`', 'Authors:\n`claude`', 'Authors:\n1. `claude`', '- Authors:',
    'Authors: Jane, claude', 'Authors: other-family, claude', 'Author: claude-opus-5-6',
    'Authors: anthropic/claude-opus-5-6:high',
    'Authors: Claude Opus', 'Authors: Gemini Neon', 'Authors: GPT 6.3', "Authors: claude's fix",
    '**Authors:**\n1. `Claude Opus`', 'Authors: Jane, Claude Opus',
  ]) {
    assert.equal((await route([gpt], marker)).block, true, marker);
    assert.equal((await route([{ ...gpt, task: `${gpt.task}\n${marker}` }], undefined, noHelium)).block, true, marker);
    assert.equal((await route([{ ...stages, steps: [marker] }])).block, true, marker);
  }
  for (const marker of ['Authors:', 'Author: gpt', 'Authors - gpt', 'Authors: gpt,', 'Authors: Sol',
    'Authors : GPT and Claude\nReview', ' Authors: gpt\nReview', 'Authors：gpt', 'Authors: gpt and Claude',
    '- Authors: gpt', '**Authors:** gpt', 'Review (Authors: gpt)',
    'Authors: gpt\nCheck\nAuthors: other-family', 'Authors: gpt\nCheck\r\nAuthors:',
    'Authors: gpt\nCheck\nAuthors:\nclaude', 'Authors: gpt\nCheck\nAuthors:\n- claude',
    'Authors: gpt\nCheck\nAuthors:\n1. claude', 'Authors: gpt\nCheck\nAuthors:\n1. Jane\n2) **claude**',
    'Authors: gpt\n- claude\nInspect', 'Authors: gpt\n\n`claude`\nInspect', 'Authors: gpt\nclaude',
    'Authors: gpt\n- Inspect the diff\n- `claude`',
    '_Authors_: gpt', 'Intro\nAuthors: __gpt__', 'Intro\n`Authors: gpt`', 'Authors: gpt\n`Authors: claude`',
    'Authors: gpt,GPT', 'Authors: gpt,claude,gemini', 'Intro\nAuthors: gpt', 'Authors: gpt\nAuthors: claude']) {
    assert.equal((await route([{ ...gpt, task: marker }])).block, true, marker);
  }
  assert.equal((await route([gpt], 'Authors: gpt')).block, true);
  assert.equal((await route([gpt], '`Authors: gpt`')).block, true);
  assert.equal((await route([{ agent: 'reviewer', steps: [gpt.task] }])).block, true);
  assert.equal((await route([{ agent: 'decision-check', task: '[design-risk] Choose\nAuthors: gpt' }])).block, true);
  const metadata = 'Review\nAuthor: Claude Shannon\nAuthor:\n  Claude Shannon\n> **Authors:**\n> `claude`\n authors = ["Jane"]\nauthors:\n  - name: Jane';
  const ordinary = { agent: 'reviewer', task: metadata };
  assert.equal((await route([ordinary], metadata)).input.tasks[0].model, helium);
  for (const body of [
    'Compare the settings for openai-codex/gpt-6.3-astra and Claude.',
    '- Compare the settings for openai-codex/gpt-6.3-astra and Claude.',
    '- Read the diff\n- Check fallback for gpt, claude and gemini.',
  ]) {
    const prose = { ...gpt, task: `Authors: gpt\n${body}` };
    assert.equal((await route([prose], metadata, noHelium)).input.tasks[0].model, opus);
  }
  assert.equal((await route([{ ...gpt, task: `${gpt.task}\n${metadata}` }], metadata, noHelium)).input.tasks[0].model, opus);
});

test('review failures are atomic, numbered, actionable and do not leak lookup exceptions', async () => {
  const { pinReviews } = await import('../omp/extensions/review-routing.ts');
  const policy = config;
  const item = { agent: 'reviewer-claude', task: 'Authors: gpt\nReview' };
  const batch = { tasks: [{ agent: 'scout', task: 'Check' }, item] };
  const blocked = async (patch, available, cause) => {
    const result = await pinReviews(batch, { ...policy, ...patch }, available);
    assert.equal(result.block, true);
    assert.equal(result.input, undefined);
    assert.match(result.reason, /Item 2: batch rejected; no tasks dispatched/);
    assert.match(result.reason, cause);
    assert.doesNotMatch(result.reason, /private payload/);
  };
  let calls = 0;
  const unexpected = async () => { calls++; return true; };
  await blocked({ modelRoles: {} }, unexpected, /modelRoles\.review_claude.*config\.yml/);
  await blocked({ disabledProviders: ['anthropic', 'antigravity-acp-provider'] }, unexpected, /disabledProviders/);
  await blocked({ disabledProviders: [' antigravity-acp-provider '] }, unexpected, /disabledProviders/);
  assert.equal(calls, 0);
  await blocked({}, async () => { calls++; throw new Error('private payload'); }, /lookup failed/);
  await blocked({}, async () => { calls++; return 'unknown'; }, /unknown/);
  assert.equal(calls, 2, 'unknown and exceptional status must not try another provider');
  for (const [state, cause] of [['depleted', /depleted/], ['reserve', /reserve/], ['missing', /not registered/], [false, /unavailable/]]) {
    await blocked({}, async () => state, cause);
  }
});

test('a batch shares candidate health only after pin and author filtering and never across calls', async () => {
  const { pinReviews } = await import('../omp/extensions/review-routing.ts');
  const helium = 'antigravity-acp-provider/gemini-helium:xhigh';
  const opus = 'anthropic/claude-opus-5-6:high';
  const policy = { modelRoles: { review_claude: `${opus}, ${helium}` } };
  const mixed = { agent: 'reviewer-claude', task: 'Authors: gpt,claude\nReview' };
  const pin = { ...mixed, task: 'Authors: gpt\nReview', model: helium };
  const calls = [];
  const route = healthy => pinReviews({ tasks: [mixed, pin] }, policy, async model => {
    calls.push(model);
    return healthy;
  });
  assert.deepEqual((await route(true)).input.tasks, [{ ...mixed, model: helium }, pin]);
  assert.deepEqual(calls, [helium]);
  assert.equal((await route(false)).block, true);
  assert.deepEqual(calls, [helium, helium]);
});

test('native reviews pin the first eligible role candidate and enforce tool restrictions', async () => {
  const { pinReviews, default: register } = await import('../omp/extensions/review-routing.ts');
  const policy = config;
  const astra = 'openai-codex/gpt-6.3-astra:high';
  const opus = 'anthropic/claude-opus-5-6:high';
  const helium = 'antigravity-acp-provider/gemini-helium:xhigh';
  const scout = { agent: 'scout', task: 'Locate tests' };
  const items = { context: 'Review', tasks: [{ agent: 'reviewer' }, scout, { agent: 'reviewer-claude' }] };
  const eligible = async model => policy.task.perCallModel === 'on' && policy.task.perCallModelAllow.includes(model.replace(LEVEL, ''));
  const first = await pinReviews(items, policy, eligible);
  assert.deepEqual(first.input.tasks, [{ agent: 'reviewer', model: helium }, scout, { agent: 'reviewer-claude', model: helium }]);
  assert.equal((await pinReviews({ agent: 'plan-review' }, policy, eligible)).block, true);
  for (const model of [opus, astra, helium]) {
    const item = { agent: 'plan-review', model };
    assert.deepEqual((await pinReviews(item, policy, eligible)).input, item);
    assert.equal((await pinReviews(item, policy, async m => m !== model)).block, true);
  }
  const hooks = {};
  register({ on(name, handler) { hooks[name] = handler; } });
  const guard = event => hooks.before_subagent_spawn(event, { agent: { kind: 'main' } });
  for (const [agent, primary, writer] of [['reviewer', astra, opus], ['reviewer-claude', opus, astra]]) {
    const ctx = { agent: { kind: 'sub', name: agent } };
    for (const toolName of ['read', 'grep', 'glob', 'yield']) {
      assert.equal(await hooks.tool_call({ toolName }, ctx), undefined);
    }
    for (const toolName of ['bash', 'write', 'edit', 'eval', 'task', 'lsp', 'web_search', 'mcp__later']) {
      assert.equal((await hooks.tool_call({ toolName }, ctx)).block, true);
    }
    assert.equal(hooks.before_subagent_spawn({ agent: 'scout', patterns: [] }, ctx).block, true);
    assert.equal((await pinReviews({ agent, tools: ['extra'] }, policy, eligible)).block, true);
    assert.equal((await pinReviews({ tools: ['extra'], tasks: [{ agent }] }, policy, eligible)).block, true);
    const fallback = await pinReviews({ agent }, policy, async model => model !== helium && eligible(model));
    assert.deepEqual(fallback.input, { agent, model: primary });
    assert.deepEqual((await pinReviews({ agent, model: primary }, policy, eligible)).input, { agent, model: primary });
    assert.equal((await pinReviews({ agent }, policy, async model => model === writer)).block, true);
    assert.equal((await pinReviews({ agent, model: writer }, policy, eligible)).block, true);
    // A review of Gemini's work explicitly pinned to the primary cannot fall back to Gemini.
    assert.equal((await pinReviews({ agent, model: primary }, policy, async model => model === helium)).block, true);
    const task = { agent, invocationKind: 'task', parentToolCallId: 'call' };
    assert.equal(guard({ ...task, patterns: [writer] }).block, true);
    assert.equal(guard({ ...task, patterns: [primary, helium] }).block, true);
    assert.equal(guard({ ...task, modelRole: 'slow', patterns: [primary] }).block, true);
    assert.equal(guard({ ...task, patterns: [helium] }), undefined);
    assert.equal(guard({ ...task, patterns: [primary] }), undefined);
    // A local override can produce the same exact selector without disabling fallback.
    assert.equal(guard({ agent, invocationKind: 'eval', patterns: [primary] }).block, true);
    assert.equal(guard({ agent, invocationKind: 'task', patterns: [primary] }).block, true);
  }
  assert.equal(guard({ agent: 'scout', patterns: [astra, opus] }), undefined);
});

test('Carbon requires a single decision trigger and cannot substitute for a review or worker', async () => {
  const { pinReviews, default: register } = await import('../omp/extensions/review-routing.ts');
  const policy = config;
  const carbon = 'antigravity-acp-provider/gemini-4-carbon:high';
  const available = async model => policy.task.perCallModelAllow.includes(model.replace(LEVEL, ''));
  const decision = { agent: 'decision-check', task: '[design-risk] Which schema violates the contract?' };
  assert.deepEqual((await pinReviews({ ...decision, steps: [] }, policy, available)).input, { ...decision, model: carbon });
  for (const trigger of ['design-risk', 'two-failed-fixes', 'conflicting-diagnoses']) {
    const item = { ...decision, task: `[${trigger}] Is there a counterexample?` };
    assert.deepEqual((await pinReviews(item, policy, available)).input, { ...item, model: carbon });
  }
  for (const item of [
    { ...decision, task: 'A three-hour build' }, { ...decision, task: '[design-risk]' },
    { ...decision, tools: ['extra'] }, { ...decision, steps: ['more'] },
    { ...decision, model: 'antigravity-acp-provider/gemini-4-neon:high' },
    { tasks: [decision, decision] }, { tasks: [{ agent: 'scout' }, decision] },
    { agent: 'plan-review', model: carbon }, { agent: 'reviewer-claude', model: carbon },
  ]) assert.equal((await pinReviews(item, policy, available)).block, true);
  assert.equal((await pinReviews(decision, policy, async m => m !== carbon)).block, true);
  const hooks = {};
  register({ on(name, handler) { hooks[name] = handler; } });
  assert.equal(hooks.before_subagent_spawn({ agent: 'task', patterns: [carbon] }, { agent: { kind: 'main' } }).block, true);
  for (const name of ['decision-check', 'plan-review']) {
    const ctx = { agent: { name, kind: 'sub' } };
    for (const toolName of ['edit', 'task', 'write', 'bash', 'eval', 'mcp__later', 'yield']) {
      assert.equal((await hooks.tool_call({ toolName }, ctx)).block, true);
    }
    assert.equal(await hooks.tool_call({ toolName: 'read' }, ctx), undefined);
  }
});

test('a Carbon dispatch spends one attempt across native and Paseo routes, compaction and reload', async () => {
  const { default: register } = await import('../omp/extensions/review-routing.ts');
  const entries = [];
  const append = entry => entries.push({ ...entry, id: entries.length, parentId: entries.at(-1)?.id });
  const user = fields => append({ type: 'message', message: { role: 'user', ...fields } });
  const hooks = {};
  const load = () => register({
    on(name, handler) { hooks[name] = handler; },
    appendEntry(customType, data) { append({ type: 'custom', customType, data }); },
  });
  const ctx = {
    agent: { kind: 'main' },
    sessionManager: { getLeafEntry: () => entries.at(-1), getEntry: id => entries[id] },
    models: { list: () => [{ provider: 'antigravity-acp-provider', id: 'gemini-4-carbon' }] },
    modelRegistry: { authStorage: { health: { model: async () => ({ state: 'healthy' }) } } },
  };
  const prepare = async toolCallId => {
    const item = { agent: 'decision-check', task: '[two-failed-fixes] Why is the race still possible?' };
    const event = { toolName: 'task', toolCallId, input: { tasks: [item] } };
    const { input } = await hooks.tool_call(event, ctx);
    return { agent: item.agent, invocationKind: 'task', parentToolCallId: toolCallId, itemIndex: 0, patterns: [input.tasks[0].model] };
  };
  load();
  user({});
  const first = await prepare('one');
  assert.equal(hooks.before_subagent_spawn({ ...first, parentToolCallId: 'other' }, ctx).block, true);
  assert.equal(hooks.before_subagent_spawn({ ...first, itemIndex: 1 }, ctx).block, true);
  assert.equal(hooks.before_subagent_spawn(first, ctx), undefined);
  assert.equal(hooks.before_subagent_spawn(first, ctx).block, true);
  append({ type: 'compaction' });
  user({ synthetic: true });
  user({ steering: true });
  user({ attribution: 'agent' });
  load();
  assert.equal(hooks.before_subagent_spawn(await prepare('two'), ctx).block, true);
  user({});
  assert.equal(hooks.before_subagent_spawn(await prepare('three'), ctx), undefined);
  const skill = { type: 'custom_message', customType: 'skill-prompt', attribution: 'user' };
  append({ ...skill, details: { steering: true } });
  append({ ...skill, attribution: 'agent' });
  append({ ...skill, customType: 'notification' });
  assert.equal(hooks.before_subagent_spawn(await prepare('steered'), ctx).block, true);
  append(skill);
  assert.equal(hooks.before_subagent_spawn(await prepare('skill'), ctx), undefined);
  assert.equal(hooks.before_subagent_spawn(await prepare('duplicate'), ctx).block, true);
  const provider = 'omp-review/antigravity-acp-provider/gemini-4-carbon';
  const create = { toolName: 'create_agent', input: { provider, initialPrompt: 'WORKBENCH_WORKER [design-risk] Check the storage choice.' } };
  assert.equal((await hooks.tool_call(create, ctx)).block, true);
  user({});
  for (const override of [{ provider: provider.replace('omp-review/', 'omp/') }, { initialPrompt: 'review my code' }]) {
    assert.equal((await hooks.tool_call({ ...create, input: { ...create.input, ...override } }, ctx)).block, true);
  }
  assert.equal((await hooks.tool_call(create, { ...ctx, agent: { kind: 'sub' } })).block, true);
  assert.equal(await hooks.tool_call(create, ctx), undefined);
  hooks.tool_result({ ...create, details: { agentId: 'abc1234-5678' } });
  append({ type: 'compaction' });
  load();
  assert.equal(hooks.before_subagent_spawn(await prepare('after-paseo'), ctx).block, true);
  assert.equal((await hooks.tool_call(create, ctx)).block, true);
  user({});
  for (const agentId of ['abc1234-5678', 'abc1234']) {
    assert.equal((await hooks.tool_call({ toolName: 'send_agent_prompt', input: { agentId } }, ctx)).block, true);
  }
  assert.equal(await hooks.tool_call({ toolName: 'send_agent_prompt', input: { agentId: 'elsewhere' } }, ctx), undefined);
  assert.equal((await hooks.tool_call({ toolName: 'update_agent', input: { agentId: 'other', settings: { model: 'gemini-4-carbon' } } }, ctx)).block, true);
});

test("the availability lookup finds Helium at xhigh, so an unpinned review starts on it", async () => {
  const { default: register } = await import("../omp/extensions/review-routing.ts");
  const hooks = {};
  register({ on(name, handler) { hooks[name] = handler; } });
  const asked = [];
  const ctx = {
    agent: { kind: "main" },
    models: { list: () => [{ provider: "antigravity-acp-provider", id: "gemini-helium", baseUrl: "" }] },
    modelRegistry: { authStorage: { health: { model: async (provider, { modelId }) => (asked.push(modelId), { state: "healthy" }) } } },
  };
  const item = { agent: "reviewer", task: "Authors: claude\nReview the patch" };
  const result = await hooks.tool_call({ toolName: "task", toolCallId: "call", input: item }, ctx);
  expect(result.input).toEqual({ ...item, model: "antigravity-acp-provider/gemini-helium:xhigh" });
  expect(asked).toEqual(["gemini-helium"]);
});

test("the adapter pin, the supported range and the shipped patch name one ACP version and two files", async () => {
  const supported = (await Bun.file(join(repo, "package.json")).json()).harness.supported["omp-antigravity-acp-provider"];
  const plugins = await Bun.file(join(repo, "omp/plugins/package.json")).json();
  const version = plugins.dependencies["omp-antigravity-acp-provider"];
  expect([supported.min, supported.max]).toEqual([version, version]);
  const ref = plugins.patchedDependencies[`omp-antigravity-acp-provider@${version}`];
  const patch = await Bun.file(join(repo, "omp/plugins", ref)).text();
  expect([...patch.matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)].map(([, a, b]) => a === b && a)).toEqual([
    "extension/runtime.mjs", "extension/runtime/models.ts",
  ]);
  expect(patch).toContain('+\t"gemini-helium": { contextWindow: 512_000, maxTokens: 65_536 },');
  expect(await Bun.file(join(repo, "omp/paseo-review.mjs")).text()).toContain(`omp-antigravity-acp-provider@${version}`);
  // This repository's own dev install applies the same patch; the launcher must accept that tree.
  const { adapterDigest, adapterPin } = await import("../omp/paseo-review.mjs");
  expect(adapterDigest(join(repo, "node_modules/omp-antigravity-acp-provider/extension"))).toBe(adapterPin);
});
