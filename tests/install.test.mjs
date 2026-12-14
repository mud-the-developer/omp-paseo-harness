import { afterAll, expect, test } from "bun:test";
import { chmod, link, lstat, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { merge, withBlock } from "../scripts/install.mjs";
import { reviewArgs } from "../omp/paseo-review.mjs";

const repo = resolve(import.meta.dir, "..");
const BEGIN = "<!-- BEGIN omp-paseo-harness -->";
const END = "<!-- END omp-paseo-harness -->";
const APPEND_SYSTEM = ".omp/agent/APPEND_SYSTEM.md";
const oldAppendBlock = `${BEGIN}\nFormer managed instructions.\n${END}\n`;

const homes = [];
async function newHome() {
  const home = await mkdtemp(join(tmpdir(), "omp-paseo-harness-"));
  homes.push(home);
  return home;
}
afterAll(() => Promise.all(homes.map(home => rm(home, { recursive: true, force: true }))));

async function install(home, ...args) {
  const child = Bun.spawn([process.execPath, join(repo, "scripts", "install.mjs"), "--home", home, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, code };
}

async function put(home, relative, content, mode) {
  const path = join(home, relative);
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
  if (mode !== undefined) await chmod(path, mode);
  return path;
}

const yaml = async path => Bun.YAML.parse(await readFile(path, "utf8"));
const json = async path => JSON.parse(await readFile(path, "utf8"));

test("a dry run writes nothing", async () => {
  const home = await newHome();
  const { stdout, code } = await install(home);
  expect(code).toBe(0);
  expect(stdout).toContain("DRY-RUN");
  expect(stdout).toMatch(/create\s+\.omp\/agent\/config\.yml/);
  expect(await readdir(home)).toEqual([]);
});

test("an empty home gets the OMP files, and Paseo is skipped until its config exists", async () => {
  const home = await newHome();
  const first = await install(home, "--apply");
  expect(first.code).toBe(0);
  expect(first.stdout).toMatch(/skip\s+\.paseo\/config\.json/);

  // A new config file is the source as written, so its comments survive.
  expect(await readFile(join(home, ".omp/agent/config.yml"), "utf8")).toBe(
    await readFile(join(repo, "omp/config.yml"), "utf8"),
  );
  expect(await readFile(join(home, ".agents/model-harness.json"), "utf8")).toBe(
    await readFile(join(repo, "omp/model-harness.json"), "utf8"),
  );
  expect(await readFile(join(home, ".omp/agent/extensions/model-harness.ts"), "utf8")).toBe(
    await readFile(join(repo, "omp/extensions/model-harness.ts"), "utf8"),
  );
  expect(await readFile(join(home, ".omp/agent/agents/reviewer-claude.md"), "utf8")).toBe(
    await readFile(join(repo, "omp/agents/reviewer-claude.md"), "utf8"),
  );
  for (const file of ["SKILL.md", "references/native.md", "references/paseo.md", "references/decision.md"]) {
    expect(await readFile(join(home, ".agents/skills/omp-paseo-workbench", file), "utf8")).toBe(
      await readFile(join(repo, "omp/skills/omp-paseo-workbench", file), "utf8"),
    );
  }
  // The instruction block sends the lead to this skill by name.
  const named = (await readFile(join(home, ".omp/agent/AGENTS.md"), "utf8")).match(/Read the `([a-z0-9-]+)` skill/)[1];
  expect(await readFile(join(home, ".agents/skills", named, "SKILL.md"), "utf8")).toContain(`name: ${named}\n`);
  expect(await readFile(join(home, ".omp/agent/AGENTS.md"), "utf8")).toStartWith(BEGIN);
  expect(await lstat(join(home, APPEND_SYSTEM)).catch(error => error.code)).toBe("ENOENT");
  expect(await readdir(home)).not.toContain(".paseo");

  const second = await install(home, "--apply");
  expect(second.stdout).toContain("Nothing to change.");
});

test("an existing setup keeps everything the harness does not manage", async () => {
  const home = await newHome();
  const localConfig = [
    "theme: dark",
    "modelRoles:",
    "  default: local/model",
    "  mine: local/other",
    "retry:",
    "  fallbackChains:",
    "    local/model:",
    "      - local/other",
    "",
  ].join("\n");
  const configPath = await put(home, ".omp/agent/config.yml", localConfig);
  const agentsPath = await put(home, ".omp/agent/AGENTS.md", "# Mine\n\nKeep this.\n");
  const agentPath = await put(home, ".omp/agent/agents/reviewer-claude.md", "# Old reviewer\n");
  const localPaseo = {
    version: 1,
    daemon: {
      auth: { password: "kept-hash" },
      agentProfiles: [
        { id: "plan", name: "Old plan", provider: "claude", model: "old", modeId: "write" },
        { id: "mine", name: "Mine", provider: "omp", model: "local/model" },
      ],
    },
    agents: {
      providers: {
        claude: { enabled: true },
        omp: { additionalModels: [{ id: "local/model", label: "Local", isDefault: true }] },
      },
      skills: { selection: { mode: "all" } },
    },
  };
  const paseoPath = await put(home, ".paseo/config.json", localPaseo, 0o600);

  const { stdout, code } = await install(home, "--apply");
  expect(code).toBe(0);

  const config = await yaml(configPath);
  const managed = await yaml(join(repo, "omp/config.yml"));
  expect(config.theme).toBe("dark");
  expect(config.modelRoles.mine).toBe("local/other");
  expect(config.modelRoles.default).toBe(managed.modelRoles.default);
  expect(config.retry.fallbackChains["local/model"]).toEqual(["local/other"]);
  expect(config.retry.fallbackChains["antigravity-acp-provider/gemini-4-neon:xhigh"]).toEqual(
    managed.retry.fallbackChains["antigravity-acp-provider/gemini-4-neon:xhigh"],
  );

  const agents = await readFile(agentsPath, "utf8");
  expect(agents).toStartWith(`# Mine\n\nKeep this.\n\n${BEGIN}\n`);
  expect(await readFile(agentPath, "utf8")).toBe(await readFile(join(repo, "omp/agents/reviewer-claude.md"), "utf8"));

  const paseo = await json(paseoPath);
  const shipped = await json(join(repo, "paseo/config.json"));
  expect(paseo.version).toBe(1);
  expect(paseo.daemon.auth).toEqual({ password: "kept-hash" });
  expect(paseo.daemon.agentProfiles.map(profile => profile.id)).toEqual([
    "plan",
    "mine",
    ...shipped.daemon.agentProfiles.map(profile => profile.id).filter(id => id !== "plan"),
  ]);
  // A profile with a managed id is replaced whole, so the old mode does not linger.
  expect(paseo.daemon.agentProfiles[0]).toMatchObject({
    id: "plan", provider: "omp-lead", model: "anthropic/claude-opus-5-5", thinkingOptionId: "medium",
  });
  expect(paseo.daemon.agentProfiles[0]).not.toHaveProperty("modeId");
  expect(paseo.daemon.agentProfiles[1]).toEqual(localPaseo.daemon.agentProfiles[1]);
  expect(paseo.agents.providers.claude).toEqual({ enabled: true });
  expect(paseo.agents.providers.omp.enabled).toBe(true);
  expect(paseo.agents.providers.omp.additionalModels.filter(model => model.isDefault).map(model => model.id)).toEqual([
    "anthropic/claude-opus-5-5",
  ]);
  expect(paseo.agents.providers.omp.additionalModels[0]).toEqual({ id: "local/model", label: "Local" });
  // The user's skill selection is replaced by the four skills this setup uses.
  expect(paseo.agents.skills).toEqual({
    selection: { mode: "custom", skills: ["paseo", "paseo-advisor", "paseo-committee", "paseo-handoff"] },
  });
  expect((await stat(paseoPath)).mode & 0o777).toBe(0o600);

  const backupRoot = join(home, ".omp/config-backups");
  const [backup] = await readdir(backupRoot);
  expect(stdout).toContain(join(backupRoot, backup));
  expect(await readFile(join(backupRoot, backup, ".omp/agent/config.yml"), "utf8")).toBe(localConfig);
  expect(await readFile(join(backupRoot, backup, ".omp/agent/agents/reviewer-claude.md"), "utf8")).toBe("# Old reviewer\n");
  expect(await json(join(backupRoot, backup, ".paseo/config.json"))).toEqual(localPaseo);
  expect((await stat(join(backupRoot, backup, ".paseo/config.json"))).mode & 0o777).toBe(0o600);

  const again = await install(home, "--apply");
  expect(again.stdout).toContain("Nothing to change.");
  expect(await readdir(backupRoot)).toEqual([backup]);
});

test("the old append block is removed and the user's text and permissions are retained", async () => {
  const home = await newHome();
  const mine = "\uFEFFLocal instructions: café. \r\n";
  const legacy = `${mine}\n${oldAppendBlock}`;
  const path = await put(home, APPEND_SYSTEM, legacy, 0o640);

  const dry = await install(home, "--only", "omp");
  expect(dry.code).toBe(0);
  expect(dry.stdout).toMatch(/remove\s+\.omp\/agent\/APPEND_SYSTEM\.md/);
  expect(await readFile(path, "utf8")).toBe(legacy);
  expect(await readdir(join(home, ".omp"))).toEqual(["agent"]);

  const apply = await install(home, "--apply", "--only", "omp");
  expect(apply.code).toBe(0);
  expect(await readFile(path, "utf8")).toBe(mine);
  expect((await stat(path)).mode & 0o777).toBe(0o640);
  const backupRoot = join(home, ".omp/config-backups");
  const [backup] = await readdir(backupRoot);
  expect(await readFile(join(backupRoot, backup, APPEND_SYSTEM), "utf8")).toBe(legacy);
  expect((await install(home, "--apply")).stdout).toContain("Nothing to change.");
  expect(await readdir(backupRoot)).toEqual([backup]);
});

test("an old append block between user instructions is removed without altering either side", async () => {
  const home = await newHome();
  const before = "First.\r\n\r\n";
  const after = "\r\nLast.  ";
  const path = await put(home, APPEND_SYSTEM, before + oldAppendBlock.replaceAll("\n", "\r\n") + after);

  const { code } = await install(home, "--apply");
  expect(code).toBe(0);
  expect(await readFile(path, "utf8")).toBe(before + after);
});

test("an append file containing only the old block is backed up and deleted", async () => {
  const home = await newHome();
  const path = await put(home, APPEND_SYSTEM, oldAppendBlock);

  const { code } = await install(home, "--apply");
  expect(code).toBe(0);
  expect(await lstat(path).catch(error => error.code)).toBe("ENOENT");
  const backupRoot = join(home, ".omp/config-backups");
  const [backup] = await readdir(backupRoot);
  expect(await readFile(join(backupRoot, backup, APPEND_SYSTEM), "utf8")).toBe(oldAppendBlock);
});

test("an append file without managed markers is left alone", async () => {
  const home = await newHome();
  const mine = "\uFEFF# Mine\r\n\r\nKeep this.\r\n";
  const path = await put(home, APPEND_SYSTEM, mine, 0o640);

  const { code } = await install(home, "--apply");
  expect(code).toBe(0);
  expect(await readFile(path, "utf8")).toBe(mine);
  expect((await stat(path)).mode & 0o777).toBe(0o640);
  expect(await readdir(join(home, ".omp"))).toEqual(["agent"]);
});

test("a linked append file without managed markers does not stop the install", async () => {
  const home = await newHome();
  const elsewhere = await put(home, "dotfiles/APPEND_SYSTEM.md", "# Mine\n");
  await mkdir(join(home, ".omp/agent"), { recursive: true });
  await symlink(elsewhere, join(home, APPEND_SYSTEM));

  const { code } = await install(home, "--apply");
  expect(code).toBe(0);
  expect((await lstat(join(home, APPEND_SYSTEM))).isSymbolicLink()).toBe(true);
  expect(await readFile(elsewhere, "utf8")).toBe("# Mine\n");
});

test("malformed markers in an old append file stop planning before any write", async () => {
  for (const broken of [`${BEGIN}\n`, `${END}\n`, `${END}\n${BEGIN}\n`, oldAppendBlock.repeat(2), `${oldAppendBlock}Text: ${BEGIN}\n`]) {
    const home = await newHome();
    const path = await put(home, APPEND_SYSTEM, broken);

    const { stderr, code } = await install(home, "--apply");
    expect(code).toBe(1);
    expect(stderr).toContain("expected one BEGIN and one END");
    expect(await readFile(path, "utf8")).toBe(broken);
    expect(await readdir(home)).toEqual([".omp"]);
    expect(await readdir(join(home, ".omp"))).toEqual(["agent"]);
    expect(await readdir(join(home, ".omp/agent"))).toEqual(["APPEND_SYSTEM.md"]);
  }
});

test("Paseo-only installs require current review guards and leave OMP alone", async () => {
  const home = await newHome();
  await put(home, ".paseo/config.json", {});
  const refused = await install(home, "--only", "paseo", "--apply");
  expect(refused.code).toBe(1);
  expect(await json(join(home, ".paseo/config.json"))).toEqual({});
  expect((await install(home, "--only", "omp", "--apply")).code).toBe(0);
  expect(await json(join(home, ".paseo/config.json"))).toEqual({});
  const configPath = join(home, ".omp/agent/config.yml");
  const before = await readFile(configPath, "utf8");
  const { code } = await install(home, "--apply", "--only", "paseo");
  expect(code).toBe(0);
  expect(await readFile(configPath, "utf8")).toBe(before);
  expect((await json(join(home, ".paseo/config.json"))).pluginsEnabled).toBe(true);
});

test("the subscription switch updates both surfaces, stays off and never enables a different provider", async () => {
  const home = await newHome();
  const config = await put(home, ".omp/agent/config.yml", "disabledProviders: [other]\n");
  const path = await put(home, ".paseo/config.json", {
    agents: { providers: { omp: { paseoTools: { disabledTools: ["custom_tool"] } } } },
  });
  expect((await install(home, "--gpt", "off", "--only", "paseo", "--apply")).code).toBe(1);
  expect((await install(home, "--audit")).code).toBe(1);
  expect((await yaml(config)).disabledProviders).toEqual(["other"]);
  for (const off of [false, true, false]) {
    const result = await install(home, "--gpt", off ? "off" : "on", "--apply");
    expect(result.code, result.stderr).toBe(0);
    const omp = await yaml(config);
    const paseo = await json(path);
    expect(omp.disabledProviders).toEqual(off ? ["other", "openai-codex"] : ["other"]);
    const { omp: ordinary, "omp-lead": lead, "omp-review": review } = paseo.agents.providers;
    expect(ordinary.paseoTools.disabledTools).toContain("create_agent");
    expect(lead.paseoTools.disabledTools).not.toContain("create_agent");
    expect(review.paseoTools.enabled).toBe(false);
    for (const provider of [ordinary, lead]) {
      expect(provider.paseoTools.disabledTools).toContain("custom_tool");
      expect(provider.additionalModels.some(m => m.id.startsWith("openai-codex/"))).toBe(!off);
      expect(provider.additionalModels.filter(m => m.isDefault).map(m => m.id)).toEqual(["anthropic/claude-opus-5-5"]);
    }
    const byId = Object.fromEntries(paseo.daemon.agentProfiles.map(item => [item.id, item]));
    expect(byId.build.model).toBe(off ? "anthropic/claude-opus-5-5" : "openai-codex/gpt-6.3-astra");
    expect(byId.quick.model).toBe(off ? "anthropic/claude-haiku-5-5" : "openai-codex/gpt-6.3-astra");
    expect(byId.review.model).toBe("antigravity-acp-provider/gemini-4-neon");
    if (off) expect(JSON.stringify([omp.modelRoles, omp.retry, omp.task, omp.compaction, paseo])).not.toContain("openai-codex/");
    expect((await install(home, "--audit")).code).toBe(0);
    expect((await install(home, "--audit", "--only", "paseo")).code).toBe(0);
  }
});

test("an upgrade retires the shipped writable review and old model keys, not custom settings", async () => {
  const home = await newHome();
  const config = await put(home, ".omp/agent/config.yml", `task:
  agentModelOverrides:
    reviewer: "@review"
    special: mine
compaction:
  modelThresholds:
    openai-codex/gpt-6.2-sol: f380000
    openai-codex/gpt-6.2-astra: f500000
retry:
  fallbackChains:
    openai-codex/gpt-6.2-astra: [anthropic/claude-opus-5-5, antigravity-acp-provider/gemini-4-neon]
`);
  const old = {
    id: "routine-review", name: "Routine review · Neon", provider: "omp",
    model: "antigravity-acp-provider/gemini-4-neon", thinkingOptionId: "high",
    notes: "Use for routine review: a quick, independent, read-only check of any code or behavior change before it is reported done.",
  };
  const custom = { ...old, notes: "My independent profile" };
  const path = await put(home, ".paseo/config.json", { daemon: { agentProfiles: [old, custom] } });
  expect((await install(home, "--apply")).code).toBe(0);
  const omp = await yaml(config);
  expect(omp.task.agentModelOverrides).not.toHaveProperty("reviewer");
  expect(omp.task.agentModelOverrides.special).toBe("mine");
  expect(omp.compaction.modelThresholds["openai-codex/gpt-6.2-sol"]).toBeUndefined();
  expect(omp.compaction.modelThresholds["openai-codex/gpt-6.2-astra"]).toBe("f500000");
  expect(omp.retry.fallbackChains["openai-codex/gpt-6.2-astra"]).toBeUndefined();
  expect((await json(path)).daemon.agentProfiles.filter(p => p.id === old.id)).toEqual([custom]);
  await put(home, ".omp/agent/review.yml", "retry: {modelFallback: true}\n");
  const stale = await install(home, "--only", "paseo", "--apply");
  expect(stale.code).toBe(1);
  expect(stale.stderr).toContain("review.yml");
});

test("a review cannot substitute another model, expand tools or trust a changed guard", async () => {
  const home = await newHome();
  expect((await install(home, "--only", "omp", "--apply")).code).toBe(0);
  const scratch = await mkdtemp(join(tmpdir(), "paseo-omp-integration-"));
  homes.push(scratch);
  const bridge = await put(scratch, "paseo-integration.mjs", "export default function integration() {}\n", 0o600);
  const args = ["--mode", "rpc-ui", "--no-session", "--extension", bridge];
  const opus = ["--model", "anthropic/claude-opus-5-5"];
  const result = await reviewArgs([...args, ...opus], home);
  expect(result.slice(0, 5)).toEqual(["--mode", "rpc-ui", "--no-lsp", "--tools", "read,grep,glob"]);
  expect(result).not.toContain("--extension");
  expect(result).toContain(join(home, ".omp/agent/extensions/review-routing.ts"));
  for (const model of ["gemini-4-carbon", "antigravity-acp-provider/gemini-4-neon"]) {
    await expect(reviewArgs([...args, "--model", model], home)).rejects.toThrow("No Antigravity adapter");
  }
  await expect(reviewArgs([...args, "--tools", "bash"], home)).rejects.toThrow("Unexpected review argument");
  await expect(reviewArgs([...args, "--extension", bridge], home)).rejects.toThrow("Unexpected review argument");
  await chmod(bridge, 0o644);
  await expect(reviewArgs(args, home)).rejects.toThrow("private Paseo integration");
  await put(home, ".omp/agent/review.yml", "retry: {modelFallback: true}\n");
  await expect(reviewArgs(args, home)).rejects.toThrow("changed review dependency");
});

test("a problem in one file stops the run before anything is written", async () => {
  const home = await newHome();
  const elsewhere = await put(home, "dotfiles/AGENTS.md", "# Linked\n");
  await mkdir(join(home, ".omp/agent"), { recursive: true });
  await symlink(elsewhere, join(home, ".omp/agent/AGENTS.md"));

  const { stderr, code } = await install(home, "--apply");
  expect(code).toBe(1);
  expect(stderr).toContain("symbolic link");
  expect(await readdir(join(home, ".omp/agent"))).toEqual(["AGENTS.md"]);
  expect((await lstat(join(home, ".omp/agent/AGENTS.md"))).isSymbolicLink()).toBe(true);
  expect(await readFile(elsewhere, "utf8")).toBe("# Linked\n");
});

test("a linked skill folder stops the run before anything is written", async () => {
  const home = await newHome();
  const outside = await newHome();
  const sentinel = await put(outside, "SKILL.md", "# Fork\n");
  const skills = join(home, ".agents/skills");
  const linkPath = join(skills, "omp-paseo-workbench");
  await mkdir(skills, { recursive: true });
  await symlink(outside, linkPath, "dir");

  const { stderr, code } = await install(home, "--apply");
  expect(code).toBe(1);
  expect(stderr).toContain(`${linkPath} is a symbolic link`);
  expect(await readFile(sentinel, "utf8")).toBe("# Fork\n");
  expect(await readdir(outside)).toEqual(["SKILL.md"]);
  expect(await readdir(home)).toEqual([".agents"]);
  expect(await readdir(join(home, ".agents"))).toEqual(["skills"]);
  expect(await readdir(skills)).toEqual(["omp-paseo-workbench"]);
  expect((await lstat(linkPath)).isSymbolicLink()).toBe(true);
});

test("a linked references folder inside the skill stops the run before anything is written", async () => {
  const home = await newHome();
  const outside = await newHome();
  const skill = join(home, ".agents/skills/omp-paseo-workbench");
  await mkdir(skill, { recursive: true });
  await symlink(outside, join(skill, "references"), "dir");

  const { stderr, code } = await install(home, "--apply");
  expect(code).toBe(1);
  expect(stderr).toContain(`${join(skill, "references")} is a symbolic link`);
  expect(await readdir(outside)).toEqual([]);
  expect(await readdir(skill)).toEqual(["references"]);
  expect(await readdir(home)).toEqual([".agents"]);
});

test("a linked skills root can receive the managed skill", async () => {
  const home = await newHome();
  const outside = await newHome();
  await mkdir(join(home, ".agents"));
  await symlink(outside, join(home, ".agents/skills"), "dir");

  expect((await install(home, "--apply")).code).toBe(0);
  for (const file of ["SKILL.md", "references/native.md"]) {
    expect(await readFile(join(outside, "omp-paseo-workbench", file), "utf8")).toBe(
      await readFile(join(repo, "omp/skills/omp-paseo-workbench", file), "utf8"),
    );
  }
});

test("a hard-linked target and a target that is not UTF-8 are refused untouched", async () => {
  const linked = await newHome();
  const original = await put(linked, "dotfiles/AGENTS.md", "# Shared\n");
  await mkdir(join(linked, ".omp/agent"), { recursive: true });
  await link(original, join(linked, ".omp/agent/AGENTS.md"));
  const first = await install(linked, "--apply");
  expect(first.code).toBe(1);
  expect(first.stderr).toContain("hard links");
  expect((await stat(original)).nlink).toBe(2);
  expect(await readdir(join(linked, ".omp/agent"))).toEqual(["AGENTS.md"]);

  const latin = await newHome();
  // "café" in Latin-1: a lenient decode would rewrite the last byte as U+FFFD.
  const bytes = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]);
  const agents = join(latin, ".omp/agent/AGENTS.md");
  await mkdir(join(latin, ".omp/agent"), { recursive: true });
  await writeFile(agents, bytes);
  const second = await install(latin, "--apply");
  expect(second.code).toBe(1);
  expect(second.stderr).toContain("UTF-8");
  expect(Buffer.compare(await readFile(agents), bytes)).toBe(0);
  expect(await readdir(join(latin, ".omp/agent"))).toEqual(["AGENTS.md"]);
});

test("markers mentioned in the user's own text are refused, and the file is left as it was", async () => {
  const home = await newHome();
  // Replacing "everything between the markers" here would delete the user's rules.
  const mine = `# Mine\n\nI once used \`${BEGIN}\` here.\n\n## My rules\n\n- Ask before pushing.\n\nIt ended with \`${END}\`.\n`;
  const agents = await put(home, ".omp/agent/AGENTS.md", mine);

  const { stderr, code } = await install(home, "--apply");
  expect(code).toBe(1);
  expect(stderr).toContain("marker");
  expect(await readFile(agents, "utf8")).toBe(mine);
  expect(await readdir(join(home, ".omp/agent"))).toEqual(["AGENTS.md"]);
});

test("the instruction block is replaced in place on a later run", () => {
  const first = withBlock("# Mine\n", "one");
  const second = withBlock(`${first}\nAfter the block.\n`, "two");
  expect(second).toBe(`# Mine\n\n${BEGIN}\ntwo\n${END}\n\nAfter the block.\n`);
  expect(withBlock(second, "two")).toBe(second);
  // Appending keeps every byte of the user's text, trailing whitespace included.
  for (const mine of ["no newline", "one\n", "two\n\n", "  \n", "crlf\r\n"]) {
    expect(withBlock(mine, "x").startsWith(mine), JSON.stringify(mine)).toBe(true);
    expect(withBlock(mine, "x").endsWith(`\n\n${BEGIN}\nx\n${END}\n`), JSON.stringify(mine)).toBe(true);
  }
  for (const broken of [`${BEGIN}\nno end\n`, `${END}\n${BEGIN}\n`, `${BEGIN}\n${END}\n${BEGIN}\n${END}\n`]) {
    expect(() => withBlock(broken, "x"), broken).toThrow("marker");
  }
});

test("a managed list is merged by id even when the user's list has entries without one", () => {
  const existing = [
    { id: "mine", name: "Mine" },
    { name: "no id", isDefault: true },
    { id: "plan", modeId: "write" },
    { id: "plan", stale: true },
  ];
  expect(merge(existing, [{ id: "plan", model: "new", isDefault: true }, { id: "build" }])).toEqual([
    { id: "mine", name: "Mine" },
    { name: "no id" },
    { id: "plan", model: "new", isDefault: true },
    { id: "build" },
  ]);
});

test("a list without ids is replaced, and a key named __proto__ stays data", () => {
  expect(merge({ list: ["a", "b"], keep: 1 }, { list: ["c"] })).toEqual({ list: ["c"], keep: 1 });
  const merged = merge(JSON.parse('{"__proto__": {"local": true}}'), JSON.parse('{"__proto__": {"managed": true}}'));
  expect(Object.getPrototypeOf(merged)).toBe(Object.prototype);
  expect(Object.getOwnPropertyDescriptor(merged, "__proto__").value).toEqual({ local: true, managed: true });
});

test("an existing ai-memory MCP entry is switched off and the rest of the file is kept", async () => {
  const home = await newHome();
  const local = {
    mcpServers: {
      "ai-memory": { type: "stdio", command: "ai-memory", args: ["mcp-bridge"], enabled: true },
      other: { command: "other", env: { TOKEN: "kept-token" } },
    },
    mine: 1,
  };
  const path = await put(home, ".omp/agent/mcp.json", local, 0o640);

  const { stdout, code } = await install(home, "--apply", "--only", "omp");
  expect(code).toBe(0);
  expect(await json(path)).toEqual({
    mcpServers: { "ai-memory": { ...local.mcpServers["ai-memory"], enabled: false }, other: local.mcpServers.other },
    mine: 1,
  });
  expect((await stat(path)).mode & 0o777).toBe(0o640);
  const backupRoot = join(home, ".omp/config-backups");
  const [backup] = await readdir(backupRoot);
  expect(stdout).toContain(join(backupRoot, backup));
  expect(await json(join(backupRoot, backup, ".omp/agent/mcp.json"))).toEqual(local);
  expect((await stat(join(backupRoot, backup, ".omp/agent/mcp.json"))).mode & 0o777).toBe(0o640);

  const again = await install(home, "--apply", "--only", "omp");
  expect(again.stdout).toContain("Nothing to change.");
});

test("an MCP file the switch would not change is left alone, linked or not", async () => {
  const untouched = [
    { mcpServers: { other: { command: "other" } } },
    { mcpServers: { "ai-memory": "not a mapping" } },
    { mcpServers: [] },
    { mcpServers: { "ai-memory": { command: "ai-memory", enabled: false } } },
    "not json",
  ];
  for (const content of untouched) {
    for (const linked of [false, true]) {
      const home = await newHome();
      const real = await put(home, linked ? "dotfiles/mcp.json" : ".omp/agent/mcp.json", content);
      const before = await readFile(real, "utf8");
      if (linked) {
        await mkdir(join(home, ".omp/agent"), { recursive: true });
        await symlink(real, join(home, ".omp/agent/mcp.json"));
      }
      const { stdout, code } = await install(home, "--apply", "--only", "omp");
      expect(code).toBe(0);
      expect(stdout).toMatch(/(skip|same)\s+\.omp\/agent\/mcp\.json/);
      expect(await readFile(real, "utf8")).toBe(before);
      expect((await lstat(join(home, ".omp/agent/mcp.json"))).isSymbolicLink()).toBe(linked);
    }
  }

  // Nothing registered: the file is not created.
  const empty = await newHome();
  expect((await install(empty, "--apply", "--only", "omp")).stdout).toMatch(/skip\s+\.omp\/agent\/mcp\.json/);
  expect(await lstat(join(empty, ".omp/agent/mcp.json")).catch(error => error.code)).toBe("ENOENT");

  // An unreadable file cannot be shown to need the switch, so it does not stop the install.
  const locked = await newHome();
  await put(locked, ".omp/agent/mcp.json", {}, 0o000);
  expect((await install(locked, "--apply", "--only", "omp")).code).toBe(0);

  // A linked file that would change is refused like any other target, before anything is written.
  const home = await newHome();
  const real = await put(home, "dotfiles/mcp.json", { mcpServers: { "ai-memory": { command: "ai-memory" } } });
  await mkdir(join(home, ".omp/agent"), { recursive: true });
  await symlink(real, join(home, ".omp/agent/mcp.json"));
  const { stderr, code } = await install(home, "--apply", "--only", "omp");
  expect(code).toBe(1);
  expect(stderr).toContain("symbolic link");
  expect(await json(real)).toEqual({ mcpServers: { "ai-memory": { command: "ai-memory" } } });
  expect(await readdir(join(home, ".omp/agent"))).toEqual(["mcp.json"]);
});
