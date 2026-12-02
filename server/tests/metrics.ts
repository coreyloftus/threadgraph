import { expect } from "vitest";
export function expectMetrics(
  metrics: Record<string, number>,
  queries?: number,
) {
  expect(Object.keys(metrics).sort()).toEqual([
    "elapsedMs",
    "executeMs",
    "parseMs",
    "planMs",
    "queries",
  ]);
  for (const value of Object.values(metrics))
    expect(value).toBeGreaterThanOrEqual(0);
  expect(metrics.queries).toBeGreaterThan(0);
  if (queries !== undefined) expect(metrics.queries).toBe(queries);
}
