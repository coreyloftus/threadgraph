import { expectMetrics } from "./metrics.js";
import { afterEach, beforeEach, it, expect } from "vitest";
import { catalogQuery } from "../src/db/queries.js";
import { closet } from "./closet.js";
let f: Awaited<ReturnType<typeof closet>>;
beforeEach(async () => {
  f = await closet();
});
afterEach(() => f.store.close());
it("counts real coverage and ranks three simulated closet additions without persisting them", async () => {
  const before = await (await f.app.request("/api/graph/overview")).json();
  const r = await f.app.request("/api/insights/gaps");
  expect(r.status).toBe(200);
  const { coverage, recommendations, lowDegreeGarments, engineMetrics } =
    await r.json();
  expectMetrics(engineMetrics);
  expectMetrics(before.engineMetrics, 2);
  expect(coverage).toHaveLength(30);
  expect(coverage.find((c: any) => c.weather === "hot")).toMatchObject({
    count: 2,
    hole: false,
  });
  expect(lowDegreeGarments[0].degree).toBeGreaterThanOrEqual(0);
  expect(recommendations).toHaveLength(3);
  expect(new Set(recommendations.map((g: any) => g.slot)).size).toBe(3);
  for (const g of recommendations) {
    expect(g.unlockedOutfits).toBeGreaterThan(0);
    expect(g.name).toMatch(
      /^(Lightweight|Midweight|Heavyweight)( [A-Z][a-z]+)+$/,
    );
    expect(g.explanation).toMatch(/~[\d.]+cm/);
    expect(g.holesFilled).toBe(g.filledCells.length);
    for (const cell of g.filledCells)
      expect(
        coverage.some(
          (c: any) => c.hole && cell === c.occasion + "/" + c.weather,
        ),
      ).toBe(true);
  }
  const after = await (await f.app.request("/api/graph/overview")).json();
  expect(after.nodes).toEqual(before.nodes);
  expect(after.edges).toEqual(before.edges);
});
it("packs for the requested cells and schedules distinct outfits using only packed items", async () => {
  const r = await f.post("insights/capsule", {
    days: 4,
    occasions: ["work", "casual"],
    weathers: ["cool", "mild"],
    maxItems: 6,
  });
  expect(r.status).toBe(200);
  const plan = await r.json();
  expectMetrics(plan.engineMetrics, 3);
  const packed = plan.subgraph.nodes.map((n: any) => n.id);
  expect(packed.length).toBeLessThanOrEqual(6);
  expect(plan.uncoveredCells).toEqual([]);
  expect(plan.schedule).toHaveLength(4);
  expect(new Set(plan.schedule.map((d: any) => d.garmentIds.join())).size).toBe(
    4,
  );
  for (const day of plan.schedule) {
    expect(day.garmentIds.length).toBeGreaterThanOrEqual(3);
    expect(day.garmentIds.every((id: string) => packed.includes(id))).toBe(
      true,
    );
  }
  expect(plan.outfitsPerGarment).toBeCloseTo(
    plan.totalDistinctOutfits / packed.length,
  );
  expect(
    plan.subgraph.edges.every(
      (e: any) => packed.includes(e.source) && packed.includes(e.target),
    ),
  ).toBe(true);
});
it("reports uncovered cells when the packing limit prevents a complete outfit", async () => {
  const plan = await (
    await f.post("insights/capsule", {
      days: 2,
      occasions: ["work"],
      weathers: ["cold"],
      maxItems: 2,
    })
  ).json();
  expect(plan.schedule[0]).toMatchObject({
    day: 1,
    occasion: "work",
    weather: "cold",
    garmentIds: [],
    reason: expect.any(String),
  });
  expect(plan.totalDistinctOutfits).toBe(0);
  expect(plan.uncoveredCells).toEqual(["work/cold"]);
});
it("returns graph metrics and recent wear events", async () => {
  await f.post("outfits/log", {
    garmentIds: f.garments.slice(0, 3).map((g) => g.id),
    occasion: "casual",
    weather: "mild",
  });
  const stats = await (await f.app.request("/api/insights/stats")).json();
  expectMetrics(stats.engineMetrics, 7);
  const graph = await (await f.app.request("/api/graph/overview")).json();
  expect(graph.nodes.find((n: any) => n.type === "Outfit").label).toBe(
    "Outfit · " + stats.recentWearEvents[0].event.date,
  );
  expect(stats.averageChestEaseCm).toBeGreaterThan(0);
  expect(stats.recentWearEvents).toHaveLength(1);
  expect(stats.nodeCounts).toContainEqual({ type: "Garment", count: 7 });
  expect(stats.elapsedMs).toBeGreaterThanOrEqual(0);
});
it("executes read Cypher, preserves columns on empty results, and rejects mutations", async () => {
  const run = (cypher: string) => f.post("graph/query", { cypher });
  const count = async () =>
    await (await run("MATCH (g:Garment) RETURN count(g) AS n")).json();
  expect(await count()).toMatchObject({
    queryType: "r",
    columns: ["n"],
    rows: [{ n: 7 }],
  });
  expect(await (await run("MATCH (n:Missing) RETURN n")).json()).toMatchObject({
    columns: ["n"],
    rows: [],
  });
  expect(
    await (
      await run("MATCH (g:Garment) WHERE g.name = 'set' RETURN g // delete")
    ).json(),
  ).toMatchObject({ rows: [], truncated: false });
  const capped = await (
    await run("MATCH (g:Garment) UNWIND range(1,501) AS i RETURN [g] AS nodes")
  ).json();
  expect(capped.truncated).toBe(true);
  expect(capped.rows).toHaveLength(500);
  expect(capped.rows[0].nodes[0].properties).not.toHaveProperty("embedding");
  for (const query of [
    "CREATE (:Example)",
    "MATCH (g:Garment) DETACH DELETE g",
    "MATCH (g:Garment) SET g.name='test'",
    "MERGE (:Example)",
    "DROP INDEX garment_embed",
    "RETURN 1; CREATE (:Example)",
    "COMMIT",
  ]) {
    expect((await run(query)).status).toBe(400);
  }
  expect((await count()).rows).toEqual([{ n: 7 }]);
});
it("matches the predicted unlock count when the proposed garment joins the real closet", async () => {
  const response = await f.app.request("/api/insights/gaps");
  const { recommendations, coverage } = await response.json();
  const {
    unlockedOutfits,
    measurements,
    explanation,
    holesFilled,
    filledCells,
    ...input
  } = recommendations[0];
  const { garment } = await f.service.createGarment(input);
  const paths = await f.store.runQuery<{
    ids: string[];
    occasions: string[];
    weathers: string[];
  }>(catalogQuery());
  const actual = new Set(
    paths.rows
      .filter((row) => row.ids.includes(garment.id))
      .map((row) => JSON.stringify(row.ids)),
  );
  expect(actual.size).toBe(unlockedOutfits);
  const closed = coverage
    .filter(
      (c: { hole: boolean; occasion: string; weather: string }) =>
        c.hole &&
        new Set(
          paths.rows
            .filter(
              (r) =>
                r.occasions.includes(c.occasion) &&
                r.weathers.includes(c.weather),
            )
            .map((r) => JSON.stringify(r.ids)),
        ).size >= 2,
    )
    .map(
      (c: { occasion: string; weather: string }) =>
        c.occasion + "/" + c.weather,
    )
    .sort();
  expect(filledCells).toEqual(closed);
  expect(holesFilled).toBe(closed.length);
});
