// Reshapes one `omp usage --json` report. It imports nothing, so
// tests/omp-usage.test.mjs loads it without the Paseo SDK.

/**
 * @typedef {{
 *   id: string,
 *   label: string,
 *   scope?: { tier?: string | null, sharedGroup?: string | null } | null,
 *   window?: { durationMs?: number | null, resetsAt?: number | null } | null,
 *   amount?: { used?: number | null, usedFraction?: number | null, unit?: string | null } | null,
 * }} OmpLimit
 * @typedef {{
 *   provider: string,
 *   limits: OmpLimit[],
 *   resetCredits?: { availableCount?: number | null } | null,
 *   metadata?: {
 *     credentialId?: number | null,
 *     accountId?: string | null,
 *     email?: string | null,
 *     planType?: string | null,
 *     subscriptionPlan?: string | null,
 *   } | null,
 * }} OmpReport
 * @typedef {{
 *   label: string,
 *   scope?: { id: string, label: string },
 *   durationSeconds: number | null,
 *   usedPct: number | null,
 *   resetsAt: string | null,
 *   summary: boolean,
 * }} QuotaWindow
 */

/**
 * One window per quota. OMP repeats a shared quota once for every model that draws on it.
 * Windows of the first tier OMP lists are marked for Paseo's summary.
 *
 * @param {OmpReport} report
 * @returns {QuotaWindow[]}
 */
export function quotaWindows(report) {
  const firstTier = report.limits[0]?.scope?.tier ?? null;
  const seen = new Set();
  const windows = [];
  for (const limit of report.limits) {
    const quota = limit.scope?.sharedGroup ?? limit.id;
    if (seen.has(quota)) continue;
    seen.add(quota);
    const tier = limit.scope?.tier ?? null;
    const durationMs = limit.window?.durationMs;
    const resetsAt = limit.window?.resetsAt;
    windows.push({
      label: limit.label,
      ...(tier ? { scope: { id: tier.toLowerCase().replace(/[^a-z0-9]+/g, "-"), label: tier } } : {}),
      durationSeconds: durationMs > 0 ? durationMs / 1000 : null,
      usedPct: usedPct(limit.amount),
      // OMP reports 0 for a window that has not started.
      resetsAt: resetsAt > 0 ? new Date(resetsAt).toISOString() : null,
      summary: tier === firstTier,
    });
  }
  return windows;
}

/**
 * Paseo names a window after its tier and duration, so two quotas of one tier with the same
 * duration, or with none, would share an ID. Each later one gets a numbered ID.
 *
 * @template {{ id: string }} T
 * @param {T[]} windows
 * @returns {T[]}
 */
export function withUniqueIds(windows) {
  const count = new Map();
  return windows.map((window) => {
    const n = (count.get(window.id) ?? 0) + 1;
    count.set(window.id, n);
    return n === 1 ? window : { ...window, id: `${window.id}-${n}` };
  });
}

/** @param {OmpLimit["amount"]} amount */
function usedPct(amount) {
  let pct = null;
  if (typeof amount?.usedFraction === "number") pct = amount.usedFraction * 100;
  else if (amount?.unit === "percent" && typeof amount.used === "number") pct = amount.used;
  return pct === null ? null : Math.round(pct * 10) / 10;
}
