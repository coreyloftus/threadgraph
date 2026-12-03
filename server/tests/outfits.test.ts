import { deterministicEmbed } from "../src/domain/embeddings.js";
import { expectMetrics } from "./metrics.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { closet } from "./closet.js";
let f: Awaited<ReturnType<typeof closet>>;
beforeEach(async () => {
  f = await closet();
});
afterEach(() => f.store.close());
const conditions = { occasion: "casual", weather: "cold", rain: true };
async function recommend(change = {}) {
  const r = await f.post("outfits/recommend", { ...conditions, ...change });
  expect(r.status).toBe(200);
  return await r.json();
}
const item = (name: string) => f.garments.find((g) => g.name === name)!;
it("ranks water-resistant measured chains, with real graph evidence and timings", async () => {
  const { outfits, cypher, engineMetrics } = await recommend();
  expect(cypher).toContain("VECTOR INDEX garment_embed");
  for (const field of ["elapsedMs", "parseMs", "planMs", "executeMs"])
    expect(engineMetrics[field]).toBeGreaterThanOrEqual(0);
  expectMetrics(engineMetrics, 1 + 3 * outfits.length);
  const top = outfits[0];
  expect(top.garmentIds).toContain(item("shell").id);
  expect(top.score.rainBoost).toBeGreaterThan(0);
  const edge = (type: string, a?: string, b?: string) =>
    top.subgraph.edges.find(
      (e: any) =>
        e.type === type && (!a || e.source === a) && (!b || e.target === b),
    );
  expect(
    edge("LAYERS_OVER", item("shell").id, item("sweater").id).properties,
  ).toMatchObject({ chestEaseCm: 4, lengthDeltaCm: 0 });
  const base = top.garments.find((g: any) => g.slot === "base_top");
  expect(
    edge("LAYERS_OVER", item("sweater").id, base.id).properties.chestEaseCm,
  ).toBeGreaterThan(0);
  expect(edge("PAIRS_WITH").properties).toMatchObject({
    colorScheme: "monochrome",
    reasons: expect.any(Array),
  });
  expect(edge("PROPORTION_PAIRS").properties.silhouetteRule).toBeTruthy();
  expect(edge("HARMONIZES_WITH")).toBeTruthy();
  expect(top.stylistNote).toContain("chest ease");
  expect(top.score.total).toBeCloseTo(
    top.score.color +
      top.score.context +
      top.score.fitEase +
      top.score.history +
      top.score.proportion +
      top.score.vibe +
      top.score.rainBoost -
      top.score.recencyPenalty,
  );
});
it("anchors a bottom or layer and excludes unavailable pieces immediately", async () => {
  for (const name of ["jeans", "coat"]) {
    const anchor = item(name).id;
    const { outfits } = await recommend({ anchorGarmentId: anchor });
    expect(outfits.length).toBeGreaterThan(0);
    for (const o of outfits) expect(o.garmentIds).toContain(anchor);
  }
  await f.service.updateGarment(item("shell").id, { available: false });
  for (const o of (await recommend()).outfits)
    expect(o.garmentIds).not.toContain(item("shell").id);
  const unavailable = await recommend({ anchorGarmentId: item("shell").id });
  expect(unavailable.outfits).toEqual([]);
  expect(unavailable.relaxed).toContain(
    "Anchor garment is currently unavailable (in laundry)",
  );
});
it("excludes a newly disliked pair across nonadjacent slots", async () => {
  const o = (await recommend()).outfits[0];
  const clashPair = [item("shell").id, item("boots").id];
  const r = await f.post("outfits/feedback", {
    garmentIds: o.garmentIds,
    clashPair,
    verdict: "dislike",
    reason: "too bulky",
  });
  expect(r.status).toBe(200);
  expect(
    (
      await f.store.runQuery(
        "MATCH ()-[r:CLASHES_WITH]->() RETURN r.reason AS reason",
      )
    ).rows,
  ).toEqual([{ reason: "too bulky" }]);
  const next = (await recommend()).outfits;
  expect(next.length).toBeGreaterThan(0);
  for (const o of next)
    expect(clashPair.every((id) => o.garmentIds.includes(id))).toBe(false);
});
it("weights likes, records wear, updates mean rating, and demotes repeats", async () => {
  const input = { weather: "warm", rain: false };
  const original = (await recommend(input)).outfits[0];
  const garmentIds = original.garmentIds;
  expect(
    (await f.post("outfits/feedback", { garmentIds, verdict: "like" })).status,
  ).toBe(200);
  const liked = (await recommend(input)).outfits[0];
  expect(liked.score.history).toBeGreaterThan(original.score.history);
  for (const rating of [5, 3])
    expect(
      (
        await f.post("outfits/log", {
          garmentIds,
          rating,
          occasion: "casual",
          weather: "mild",
        })
      ).status,
    ).toBe(201);
  const next = (await recommend(input)).outfits;
  const repeat = next.find(
    (o: any) => o.garmentIds.join() === garmentIds.join(),
  );
  expect(repeat.score.recencyPenalty).toBeGreaterThan(0);
  expect(repeat.score.total).toBeLessThan(liked.score.total);
  expect(next[0].garmentIds).not.toEqual(garmentIds);
  expect(
    (
      await f.store.runQuery(
        "MATCH ()-[r:WORN_WITH]->() RETURN DISTINCT r.count AS count,r.avgRating AS rating",
      )
    ).rows,
  ).toEqual([{ count: 2, rating: 4 }]);
});
it("respects warm weather and explains a missing cold layer", async () => {
  for (const weather of ["warm", "hot"]) {
    const { outfits } = await recommend({ weather });
    expect(outfits[0].garmentIds).toHaveLength(3);
  }
  for (const name of ["shell", "sweater", "coat"])
    await f.service.updateGarment(item(name).id, { available: false });
  const { outfits } = await recommend();
  expect(outfits[0].constraints.relaxed).toContain(
    "No compatible available layer",
  );
});
it("rejects invalid requests and rolls back unknown members", async () => {
  expect(
    (await f.post("outfits/recommend", { weather: "invalid" })).status,
  ).toBe(400);
  expect(
    (
      await f.post("outfits/log", {
        occasion: "casual",
        weather: "cool",
        garmentIds: [item("tee").id, "missing"],
      })
    ).status,
  ).toBe(404);
  expect(
    (await f.store.runQuery("MATCH (o:Outfit) RETURN count(o) AS n")).rows,
  ).toEqual([{ n: 0 }]);
});
it("deduplicates mid-layer and shoe variants and honors the vector seed's laundry state", async () => {
  const input = { weather: "mild", rain: false, limit: 30 };
  const { outfits } = await recommend(input);
  const combos = outfits.map((o: any) =>
    JSON.stringify(
      ["base_top", "bottom", "outerwear"].map(
        (slot) => o.garments.find((g: any) => g.slot === slot)?.id,
      ),
    ),
  );
  expect(combos.length).toBeGreaterThan(0);
  expect(new Set(combos).size).toBe(combos.length);
  await f.service.updateGarment(item("tee").id, { available: false });
  const after = await recommend(input);
  expect(after.outfits.length).toBeGreaterThan(0);
  for (const o of after.outfits)
    expect(o.garmentIds).not.toContain(item("tee").id);
});

it("scores the mean vibe of all outfit garments and layer-bottom pairs", async () => {
  const shell = item("shell").id;
  const query = { anchorGarmentId: shell };
  const before = (await recommend(query)).outfits[0];
  const vector = deterministicEmbed(" casual cold rain");
  const { rows } = await f.store.runQuery<{ similarity: number }>(
    "MATCH (g:Garment) WHERE g.id IN $ids RETURN vector.similarity.cosine(g.embedding,$v) AS similarity",
    { ids: before.garmentIds, v: vector },
  );
  expect(before.score.vibe).toBeCloseTo(
    (20 * rows.reduce((a, r) => a + r.similarity, 0)) / rows.length,
  );
  await f.store.runQuery(
    "MATCH (l:Garment {id:$id})-[p:PAIRS_WITH]-(:Garment {slot:'bottom'}) SET p.score=p.score+1",
    { id: shell },
    { write: true },
  );
  const after = (await recommend(query)).outfits[0];
  expect(after.score.color - before.score.color).toBeCloseTo(6);
  await f.service.updateGarment(shell, { primaryColor: "navy" });
  await f.service.updateGarment(item("jeans").id, { primaryColor: "black" });
  expect((await recommend(query)).outfits).toEqual([]);
});

it("uses the local calendar day for wear and the recency cutoff", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date(2026, 10, 28, 23, 59));
    const ids = (await recommend({ weather: "warm" })).outfits[0].garmentIds;
    await f.post("outfits/log", {
      garmentIds: ids,
      occasion: "casual",
      weather: "warm",
    });
    expect(
      (await f.store.runQuery("MATCH (w:WearEvent) RETURN w.date AS date"))
        .rows,
    ).toEqual([{ date: "2026-11-28" }]);
    vi.setSystemTime(new Date(2026, 10, 29, 23, 59));
    const ranked = await recommend({
      weather: "warm",
      excludeRecentlyWornDays: 2,
    });
    expect(
      ranked.outfits.find((o: any) => o.garmentIds.join() === ids.join()).score
        .recencyPenalty,
    ).toBe(21);
  } finally {
    vi.useRealTimers();
  }
});
