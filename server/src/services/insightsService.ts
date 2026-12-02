import { measured, type QuerySession, type RelateStore } from "../db/relate.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { graph } from "../db/graph.js";
import { catalogQuery } from "../db/queries.js";
import {
  occasions,
  weathers,
  slots,
  type Garment,
  type GarmentInput,
} from "../domain/types.js";
import { pairsWith, layersOver } from "../domain/fitPhysics.js";
import { type Color } from "../domain/colorTheory.js";
type Entry = {
  ids: string[];
  density: number;
  occasions: string[];
  weathers: string[];
};
const cellKey = (o: string, w: string) => o + "/" + w;
const outfitKey = (ids: string[]) => JSON.stringify(ids);
export const trip = z.strictObject({
  days: z.int().min(1).max(60),
  occasions: z.array(z.enum(occasions)).min(1).max(6),
  weathers: z.array(z.enum(weathers)).min(1).max(5),
  maxItems: z.int().min(1).max(100).default(10),
});
function median(values: (number | undefined)[]) {
  const sorted = values
    .filter((v): v is number => v !== undefined)
    .sort((a, b) => a - b);
  if (sorted.length)
    return (
      (sorted[Math.floor((sorted.length - 1) / 2)] +
        sorted[Math.floor(sorted.length / 2)]) /
      2
    );
}
function virtualCandidates(closet: Garment[]) {
  const result: GarmentInput[] = [];
  const palette = [
    ...new Set<Color>([
      "cream",
      "olive",
      "navy",
      ...closet.map((g) => g.primaryColor),
    ]),
  ].slice(0, 6);
  for (const slot of slots.filter((s) => s !== "accessory")) {
    const peers = closet.filter((g) => g.slot === slot);
    const top = closet.filter((g) => g.slot === "base_top");
    const measurements: Partial<GarmentInput> = {};
    for (const field of slot === "bottom"
      ? (["waistCm", "riseCm"] as const)
      : slot === "footwear"
        ? (["euSize"] as const)
        : (["pitToPitCm", "lengthCm"] as const)) {
      let value = median(peers.map((g) => g[field]));
      if (
        value === undefined &&
        (field === "lengthCm" || field === "pitToPitCm")
      ) {
        value = median(top.map((g) => g[field]));
        if (value !== undefined && field === "pitToPitCm")
          value += slot === "outerwear" ? 8 : slot === "mid_layer" ? 4 : 0;
      }
      if (value !== undefined) measurements[field] = value;
    }
    if (Object.keys(measurements).length === 0) continue;
    const formality = Math.round(
      median((peers.length ? peers : closet).map((g) => g.formality)) ?? 2,
    );
    const donors = (peers.length ? peers : closet).filter(
      (g) => Math.abs(g.formality - formality) <= 1,
    );
    const suited = [...new Set(donors.flatMap((g) => g.occasions))];
    for (const primaryColor of palette)
      for (const fabricWeight of ["light", "mid", "heavy"] as const) {
        if (
          peers.some(
            (g) =>
              g.primaryColor === primaryColor &&
              g.fabricWeight === fabricWeight &&
              g.formality === formality,
          )
        )
          continue;
        const weatherBands = weathers.filter((w) =>
          fabricWeight === "light"
            ? w !== "cold"
            : fabricWeight === "heavy"
              ? ["cold", "cool"].includes(w)
              : w !== "hot",
        );
        result.push({
          name: [fabricWeight + "weight", primaryColor, slot]
            .join("_")
            .split("_")
            .map((word) => word[0].toUpperCase() + word.slice(1))
            .join(" "),
          category: slot,
          slot,
          primaryColor,
          fabricWeight,
          formality,
          weatherBands,
          occasions: suited,
          pattern: "solid",
          fit: "regular",
          fabric: "unspecified",
          waterResistant: false,
          styleTags: [],
          available: true,
          ...measurements,
        });
      }
  }
  return result;
}
async function simulate(
  c: QuerySession,
  closet: Garment[],
  holes: Map<string, number>,
) {
  const ranked = [];
  // Each batch replaces one slot only. Every returned path therefore contains exactly one virtual garment.
  const specs = virtualCandidates(closet);
  for (const slot of slots.filter((s) => s !== "accessory")) {
    const candidates = specs
      .filter((g) => g.slot === slot)
      .map((g) => ({ ...g, id: randomUUID() }));
    if (!candidates.length) continue;
    const virtualIds: string[] = candidates.map((g) => g.id);
    c.query("UNWIND $items AS item CREATE (g:Garment:Virtual) SET g += item", {
      items: candidates,
    });
    c.query(
      "MATCH (g:Virtual),(c:Color) WHERE g.id IN $virtualIds AND c.name=g.primaryColor CREATE (g)-[:HAS_COLOR]->(c)",
      { virtualIds },
    );
    for (const [type, label, field] of [
      ["SUITS", "Occasion", "occasions"],
      ["WEIGHT_FOR", "WeatherBand", "weatherBands"],
    ]) {
      c.query(
        `MATCH (g:Virtual) WHERE g.id IN $virtualIds UNWIND g.${field} AS name MATCH (n:${label} {name:name}) CREATE (g)-[:${type}]->(n)`,
        { virtualIds },
      );
    }
    const pair = [],
      layer = [];
    for (const v of candidates)
      for (const g of closet) {
        const p = pairsWith(v, g);
        if (p) pair.push({ a: v.id, b: g.id, score: p.score });
        if (layersOver(v, g)) layer.push({ a: v.id, b: g.id });
        if (layersOver(g, v)) layer.push({ a: g.id, b: v.id });
      }
    for (const [type, links] of [
      ["PAIRS_WITH", pair],
      ["LAYERS_OVER", layer],
    ] as const) {
      c.query(
        `UNWIND $links AS link MATCH (a:Garment {id:link.a}),(b:Garment {id:link.b}) CREATE (a)-[r:${type}]->(b) SET r.score=link.score`,
        { links },
      );
    }
    const query = catalogQuery({ virtualSlot: slot });
    const counts = new Map<string, Set<string>>();
    const gains = new Map<string, Map<string, Set<string>>>();
    const lookup = new Set(virtualIds);
    for (const row of (await c.queryAsync(query, { virtualIds }))
      .rows as Entry[]) {
      const v = row.ids.find((id) => lookup.has(id))!;
      if (!counts.has(v)) counts.set(v, new Set());
      const key = outfitKey(row.ids);
      counts.get(v)!.add(key);
      const cells = gains.get(v) ?? new Map<string, Set<string>>();
      gains.set(v, cells);
      for (const o of row.occasions)
        for (const w of row.weathers) {
          const cell = cellKey(o, w);
          if (!holes.has(cell)) continue;
          const paths = cells.get(cell) ?? new Set<string>();
          paths.add(key);
          cells.set(cell, paths);
        }
    }
    for (const { id, ...garment } of candidates) {
      const unlockedOutfits = counts.get(id)?.size ?? 0;
      if (!unlockedOutfits) continue;
      const { pitToPitCm, lengthCm, waistCm, riseCm, euSize } = garment;
      const targets = [
        pitToPitCm && `pit-to-pit ~${pitToPitCm}cm`,
        lengthCm && `length ~${lengthCm}cm`,
        waistCm && `waist ~${waistCm}cm`,
        riseCm && `rise ~${riseCm}cm`,
        euSize && `EU size ~${euSize}`,
      ]
        .filter(Boolean)
        .join(", ");
      const filledCells = [...(gains.get(id) ?? [])]
        .filter(([cell, paths]) => paths.size + holes.get(cell)! >= 2)
        .map(([cell]) => cell)
        .sort();
      ranked.push({
        ...garment,
        measurements: { pitToPitCm, lengthCm, waistCm, riseCm, euSize },
        unlockedOutfits,
        holesFilled: filledCells.length,
        filledCells,
        explanation: `Adding ${garment.name} (${targets}) fills ${filledCells.length} occasion–weather ${filledCells.length === 1 ? "gap" : "gaps"} and unlocks ${unlockedOutfits} new ${unlockedOutfits === 1 ? "outfit" : "outfits"}.`,
      });
    }
    c.query("MATCH (g:Virtual) WHERE g.id IN $virtualIds DETACH DELETE g", {
      virtualIds,
    });
  }
  return ranked
    .sort(
      (a, b) =>
        b.holesFilled - a.holesFilled ||
        b.unlockedOutfits - a.unlockedOutfits ||
        a.name.localeCompare(b.name),
    )
    .filter(
      (g, i, all) => all.findIndex((other) => other.slot === g.slot) === i,
    )
    .slice(0, 3);
}
type Candidate = {
  ids: string[];
  density: number;
  cells: Set<string>;
  key: string;
};
function pack(rows: Entry[], input: z.infer<typeof trip>) {
  const options = new Map<string, Candidate>();
  const cells = [
    ...new Set(
      input.occasions.flatMap((o) => input.weathers.map((w) => cellKey(o, w))),
    ),
  ];
  for (const row of rows) {
    const matches = row.occasions.flatMap((o) =>
      row.weathers.map((w) => cellKey(o, w)),
    );
    const key = outfitKey(row.ids);
    const candidate = options.get(key) ?? {
      ...row,
      key,
      cells: new Set<string>(),
    };
    matches.forEach((cell) => candidate.cells.add(cell));
    options.set(key, candidate);
  }
  const candidates = [...options.values()].sort(
    (a, b) => b.density - a.density || a.key.localeCompare(b.key),
  );
  const packed = new Set<string>();
  let unlocked: Candidate[] = [];
  const covered = new Set<string>();
  while (covered.size < cells.length || unlocked.length < input.days) {
    const bundles = new Map<
      string,
      { ids: string[]; count: number; cells: Set<string>; density: number }
    >();
    for (const candidate of candidates) {
      const ids = candidate.ids.filter((id) => !packed.has(id)).sort();
      if (!ids.length || packed.size + ids.length > input.maxItems) continue;
      const key = outfitKey(ids);
      const bundle = bundles.get(key) ?? {
        ids,
        count: 0,
        cells: new Set<string>(),
        density: 0,
      };
      bundle.count++;
      candidate.cells.forEach((c) => {
        if (!covered.has(c)) bundle.cells.add(c);
      });
      bundle.density = Math.max(bundle.density, candidate.density);
      bundles.set(key, bundle);
    }
    let best: string[] | undefined,
      bestGain = 0,
      bestDensity = 0;
    for (const bundle of bundles.values()) {
      // Adding these items also unlocks every outfit missing a subset of them.
      const subsets = bundle.ids.reduce<string[][]>(
        (sets, id) => sets.concat(sets.map((s) => [...s, id])),
        [[]],
      );
      const newCells = new Set<string>();
      let newOutfits = 0;
      for (const subset of subsets) {
        const unlockedBundle = bundles.get(outfitKey(subset));
        if (!unlockedBundle) continue;
        newOutfits += unlockedBundle.count;
        unlockedBundle.cells.forEach((c) => newCells.add(c));
      }
      const needed = Math.max(0, input.days - unlocked.length);
      const gain =
        (newCells.size * (input.days + 1) + Math.min(needed, newOutfits)) /
        bundle.ids.length;
      if (
        gain > bestGain ||
        (gain > 0 && gain === bestGain && bundle.density > bestDensity)
      ) {
        best = bundle.ids;
        bestGain = gain;
        bestDensity = bundle.density;
      }
    }
    if (!best) break;
    best.forEach((id) => packed.add(id));
    unlocked = candidates.filter((o) => o.ids.every((id) => packed.has(id)));
    unlocked.forEach((o) => o.cells.forEach((cell) => covered.add(cell)));
  }
  const used = new Set<string>(),
    scheduled = new Set<string>();
  const schedule = Array.from({ length: input.days }, (_, i) => {
    const available = cells.filter((c) => covered.has(c));
    if (!available.length) {
      const [occasion, weather] = cells[i % cells.length].split("/");
      return {
        day: i + 1,
        occasion,
        weather,
        garmentIds: [],
        reason: "No compatible outfit within the packing limit",
      };
    }
    const target =
      available.find(
        (c) =>
          !scheduled.has(c) &&
          unlocked.some((o) => !used.has(o.key) && o.cells.has(c)),
      ) ?? available[i % available.length];
    const outfit =
      unlocked.find((o) => o.cells.has(target) && !used.has(o.key)) ??
      unlocked.find((o) => !used.has(o.key)) ??
      unlocked.find((o) => o.cells.has(target))!;
    const cell = outfit.cells.has(target) ? target : [...outfit.cells][0];
    used.add(outfit.key);
    scheduled.add(cell);
    const [occasion, weather] = cell.split("/");
    return { day: i + 1, occasion, weather, garmentIds: outfit.ids };
  });
  return {
    packed: [...packed],
    schedule,
    totalDistinctOutfits: unlocked.length,
    outfitsPerGarment: packed.size ? unlocked.length / packed.size : 0,
    uncoveredCells: cells.filter((c) => !covered.has(c)),
  };
}
export class InsightsService {
  constructor(readonly store: RelateStore) {}
  gaps() {
    return this.store.transaction(
      async (conn) => {
        const c = measured(conn);
        const lowDegreeGarments =
          c.query(`MATCH (g:Garment) OPTIONAL MATCH (g)-[r:PAIRS_WITH|LAYERS_OVER]-()
    RETURN g.id AS id,g.name AS name,count(r) AS degree ORDER BY degree,name LIMIT 5`).rows;
        const rows = (await c.queryAsync(catalogQuery())).rows as Entry[];
        const coverage = occasions.flatMap((occasion) =>
          weathers.map((weather) => {
            const count = new Set(
              rows
                .filter(
                  (r) =>
                    r.occasions.includes(occasion) &&
                    r.weathers.includes(weather),
                )
                .map((r) => outfitKey(r.ids)),
            ).size;
            return { occasion, weather, count, hole: count < 2 };
          }),
        );
        const closet = c
          .query("MATCH (g:Garment) RETURN properties(g) AS g")
          .rows.map((r) => r.g as Garment);
        return {
          engineMetrics: c.engineMetrics,
          lowDegreeGarments,
          coverage,
          recommendations: await simulate(
            c,
            closet,
            new Map(
              coverage
                .filter((c) => c.hole)
                .map((c) => [cellKey(c.occasion, c.weather), c.count]),
            ),
          ),
        };
      },
      { rollback: true },
    );
  }
  capsule(input: z.infer<typeof trip>) {
    return this.store.read(async (conn) => {
      const c = measured(conn);
      const query = catalogQuery({ capsule: true });
      const rows = (
        await c.queryAsync(query, {
          occasions: input.occasions,
          weathers: input.weathers,
        })
      ).rows as Entry[];
      const { packed, ...plan } = pack(rows, input);
      const subgraph = graph(c, packed);
      return {
        engineMetrics: c.engineMetrics,
        ...plan,
        packedGarments: Object.fromEntries(
          slots.map((slot) => [
            slot,
            subgraph.nodes
              .filter((n) => n.properties.slot === slot)
              .map((n) => n.properties),
          ]),
        ),
        subgraph,
      };
    });
  }
  stats() {
    return this.store.read((conn) => {
      const c = measured(conn);
      const read = (q: string) => c.query(q).rows;
      return {
        nodeCounts: read(
          "MATCH (n) UNWIND labels(n) AS type RETURN type,count(*) AS count ORDER BY type",
        ),
        relationshipCounts: read(
          "MATCH ()-[r]->() RETURN type(r) AS type,count(*) AS count ORDER BY type",
        ),
        versatileGarments: read(
          "MATCH (g:Garment) OPTIONAL MATCH (g)-[r]-() RETURN g.id AS id,g.name AS name,count(r) AS degree ORDER BY degree DESC,name LIMIT 5",
        ),
        leastWorn: read(
          "MATCH (g:Garment) OPTIONAL MATCH (g)<-[:INCLUDES]-(:Outfit)-[:WORN_ON]->(e:WearEvent) RETURN g.id AS id,g.name AS name,count(DISTINCT e) AS wears ORDER BY wears,name LIMIT 5",
        ),
        orphans: read(
          "MATCH (g:Garment) WHERE NOT EXISTS { MATCH (g)-[:PAIRS_WITH|LAYERS_OVER]-() } RETURN g.id AS id,g.name AS name ORDER BY name",
        ),
        averageChestEaseCm:
          read(
            "MATCH ()-[r:LAYERS_OVER]->() RETURN avg(r.chestEaseCm) AS ease",
          )[0]?.ease ?? null,
        recentWearEvents: read(
          "MATCH (o:Outfit)-[:WORN_ON]->(e:WearEvent) RETURN o.id AS outfitId,properties(e) AS event ORDER BY e.date DESC LIMIT 10",
        ),
        elapsedMs: c.engineMetrics.elapsedMs,
        engineMetrics: c.engineMetrics,
      };
    });
  }
}
