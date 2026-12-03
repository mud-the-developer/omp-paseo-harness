import { expect, test } from "bun:test";
import { quotaWindows, withUniqueIds } from "../paseo/plugins/omp-usage/server/quota-windows.mjs";

test("a quota shared by several models becomes one window, summarized for the first tier", () => {
  const limit = (model, tier, windowId, durationMs, usedFraction, resetsAt) => ({
    id: `p:${tier}:${model}:${windowId}`,
    label: `${tier} ${windowId}`,
    scope: { tier, sharedGroup: `p:${tier}:${windowId}` },
    window: { durationMs, resetsAt },
    amount: { usedFraction, unit: "percent" },
  });
  const report = {
    provider: "antigravity-acp-provider",
    limits: [
      limit("neon", "Gemini Models", "7d", 604800000, 0.7200000000000001, 1796735279000),
      limit("hydrogen", "Gemini Models", "7d", 604800000, 0.7200000000000001, 1796735279000),
      limit("neon", "Gemini Models", "5h", 18000000, 0, 1796267214000),
      limit("opus", "Claude and GPT models", "7d", 604800000, 0, 0),
    ],
  };

  expect(quotaWindows(report)).toEqual([
    {
      label: "Gemini Models 7d",
      scope: { id: "gemini-models", label: "Gemini Models" },
      durationSeconds: 604800,
      usedPct: 72,
      resetsAt: "2026-12-08T13:07:59.000Z",
      summary: true,
    },
    {
      label: "Gemini Models 5h",
      scope: { id: "gemini-models", label: "Gemini Models" },
      durationSeconds: 18000,
      usedPct: 0,
      resetsAt: "2026-12-03T03:06:54.000Z",
      summary: true,
    },
    {
      label: "Claude and GPT models 7d",
      scope: { id: "claude-and-gpt-models", label: "Claude and GPT models" },
      durationSeconds: 604800,
      usedPct: 0,
      resetsAt: null,
      summary: false,
    },
  ]);
});

test("a limit without a tier or duration keeps a percent and drops any other unit", () => {
  const report = {
    provider: "openai-codex",
    limits: [
      { id: "openai-codex:primary", label: "7 days", amount: { used: 17, unit: "percent" } },
      { id: "openai-codex:spend", label: "Spend cap", amount: { used: 50, unit: "credits" } },
    ],
  };

  expect(quotaWindows(report)).toEqual([
    { label: "7 days", durationSeconds: null, usedPct: 17, resetsAt: null, summary: true },
    { label: "Spend cap", durationSeconds: null, usedPct: null, resetsAt: null, summary: true },
  ]);
});

test("windows that Paseo would name alike get distinct IDs", () => {
  const windows = [{ id: "limit", n: 1 }, { id: "weekly", n: 2 }, { id: "limit", n: 3 }, { id: "limit", n: 4 }];

  expect(withUniqueIds(windows)).toEqual([
    { id: "limit", n: 1 },
    { id: "weekly", n: 2 },
    { id: "limit-2", n: 3 },
    { id: "limit-3", n: 4 },
  ]);
});
