import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { promisify } from "node:util";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  toneFromUsedPct,
  windowFromReportedDuration,
  type UsageAccount,
  type UsageReport,
  type UsageScope,
} from "@getpaseo/plugin/server/usage";
import { z } from "zod";
import { quotaWindows, withUniqueIds } from "./server/quota-windows.mjs";

const limitSchema = z.object({
  id: z.string(),
  label: z.string(),
  scope: z.object({ tier: z.string().nullish(), sharedGroup: z.string().nullish() }).nullish(),
  window: z.object({ durationMs: z.number().nullish(), resetsAt: z.number().nullish() }).nullish(),
  amount: z
    .object({ used: z.number().nullish(), usedFraction: z.number().nullish(), unit: z.string().nullish() })
    .nullish(),
});
const reportSchema = z.object({
  provider: z.string(),
  limits: z.array(limitSchema),
  resetCredits: z.object({ availableCount: z.number().nullish() }).nullish(),
  metadata: z
    .object({
      credentialId: z.number().nullish(),
      accountId: z.string().nullish(),
      email: z.string().nullish(),
      planType: z.string().nullish(),
      subscriptionPlan: z.string().nullish(),
    })
    .nullish(),
});
const usageSchema = z.object({ reports: z.array(reportSchema) });
type OmpReport = z.infer<typeof reportSchema>;

const inputSchema = z.object({ credentialId: z.number().int().positive() }).strict();

interface Source {
  id: string;
  label: string;
  /** A copy of the icon Paseo 0.18.2 ships for this vendor, so the rows match its own. */
  icon: string;
  ompProvider: string;
  /** Paseo providers whose agents draw on these quotas. */
  providers: readonly string[];
}
const sources: readonly Source[] = [
  {
    id: "omp-codex",
    label: "Codex (OMP)",
    icon: "icons/codex.svg",
    ompProvider: "openai-codex",
    providers: ["omp"],
    // Paseo's own Codex source keys a login by its ChatGPT account ID, so logins that share
    // an account ID share a row there, and it lists nothing for an OMP agent because
    // it expects `openai/` model IDs. This source lists every login in both places.
  },
  {
    id: "omp-antigravity",
    label: "Antigravity (OMP)",
    icon: "icons/antigravity.svg",
    ompProvider: "antigravity-acp-provider",
    // Paseo's Antigravity provider runs `agy` under the login the OMP provider is linked to.
    providers: ["omp", "antigravity"],
  },
];

const run = promisify(execFile);
const REUSE_MS = 60_000;
let last: { settledAt?: number; reports: Promise<OmpReport[]> } | undefined;

/**
 * `omp usage --json` prints account emails, and Paseo logs a thrown error and shows its
 * message to clients. A failure is therefore replaced by an error that carries no output.
 * Extensions stay on: the Antigravity quota comes from one.
 */
async function readOmpUsage(): Promise<OmpReport[]> {
  let stdout: string;
  try {
    ({ stdout } = await run("omp", ["usage", "--json"], {
      cwd: homedir(),
      timeout: 15_000,
      maxBuffer: 16 * 1024 * 1024,
    }));
  } catch (error) {
    const { code, signal, killed } = error as { code?: unknown; signal?: unknown; killed?: unknown };
    throw new Error(`omp usage failed (${killed ? "timed out" : (signal ?? code ?? "unknown")})`);
  }
  try {
    return usageSchema.parse(JSON.parse(stdout)).reports;
  } catch {
    throw new Error("omp usage printed output this plugin cannot read");
  }
}

/**
 * Discovery and every account's fetch share one `omp usage` run, and its result, a failure
 * included, is reused for a minute. OMP asks each vendor with its own logins, so this
 * plugin reads no credential.
 */
function ompReports(): Promise<OmpReport[]> {
  if (last && (last.settledAt === undefined || Date.now() - last.settledAt < REUSE_MS)) return last.reports;
  const entry: NonNullable<typeof last> = { reports: readOmpUsage() };
  const settle = () => {
    entry.settledAt = Date.now();
  };
  entry.reports.then(settle, settle);
  last = entry;
  return entry.reports;
}

function inScope(scope: UsageScope, source: Source): boolean {
  if (scope.kind === "global") return true;
  if (scope.provider !== "omp") return source.providers.includes(scope.provider);
  // Like Paseo's own sources, an agent that has not reported a model matches nothing.
  return scope.model?.startsWith(`${source.ompProvider}/`) === true;
}

async function discover(scope: UsageScope, source: Source): Promise<UsageAccount[]> {
  if (!inScope(scope, source)) return [];
  const logins = (await ompReports())
    .flatMap((report) => {
      const credentialId = report.metadata?.credentialId;
      const listed =
        report.provider === source.ompProvider && Number.isInteger(credentialId) && credentialId! > 0;
      return listed ? [{ credentialId: credentialId!, email: report.metadata?.email }] : [];
    })
    .sort((a, b) => a.credentialId - b.credentialId);
  // No `provider` here: it would replace `source.providers` as Paseo's visibility hint.
  return logins.map(({ credentialId, email }) => ({
    key: String(credentialId),
    ...(email ? { label: email } : {}),
    harness: "OMP",
    input: { credentialId },
  }));
}

async function fetchUsage(input: unknown, source: Source): Promise<UsageReport> {
  const { credentialId } = inputSchema.parse(input);
  const report = (await ompReports()).find(
    (candidate) =>
      candidate.provider === source.ompProvider && candidate.metadata?.credentialId === credentialId,
  );
  if (!report) throw new Error("OMP no longer reports this login");
  const planLabel = report.metadata?.planType ?? report.metadata?.subscriptionPlan;
  const savedResets = report.resetCredits?.availableCount;
  return {
    status: "available",
    ...(planLabel ? { planLabel } : {}),
    windows: withUniqueIds(
      quotaWindows(report).map((window) =>
        windowFromReportedDuration({
          durationSeconds: window.durationSeconds,
          scope: window.scope,
          unknown: { id: "limit", label: window.label, shortLabel: "" },
          utilizationPct: window.usedPct,
          resetsAt: window.resetsAt,
          summary: window.summary,
          tone: toneFromUsedPct(window.usedPct),
        }),
      ),
    ),
    details: savedResets ? [{ id: "saved_resets", label: "Saved resets", value: String(savedResets) }] : [],
  };
}

export default function contribute(server: PluginServerContext) {
  for (const source of sources) {
    server.registerUsageSource({
      id: source.id,
      label: source.label,
      icon: source.icon,
      providers: source.providers,
      input: inputSchema,
      discover: (scope) => discover(scope, source),
      fetch: (input) => fetchUsage(input, source),
    });
  }
  return () => {};
}
