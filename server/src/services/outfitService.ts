import { config } from "../config.js";
import { currentProfile } from "../routes/profile.js";
import {
  composeBook,
  cachedBook,
  lookbookKey,
  topSwatches,
} from "./lookbookService.js";
import { randomUUID } from "node:crypto";
import type { Connection } from "@relate/relate";
import { measured, type QuerySession } from "../db/relate.js";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { RelateStore } from "../db/relate.js";
import { recommendQuery } from "../db/queries.js";
import { graph } from "../db/graph.js";
import { occasions, weathers } from "../domain/types.js";
import { embedText, generateStylistNote } from "./aiService.js";
const id = z.string().min(1).max(200);
const garmentIds = z
  .array(id)
  .min(2)
  .max(6)
  .refine((ids) => new Set(ids).size === ids.length, "Duplicate garment");
const conditions = { occasion: z.enum(occasions), weather: z.enum(weathers) };
export const recommendation = z.strictObject({
  ...conditions,
  prompt: z.string().max(2000).default(""),
  rain: z.boolean().default(false),
  anchorGarmentId: id.nullish(),
  excludeRecentlyWornDays: z.int().min(0).max(365).default(5),
  limit: z.int().min(1).max(30).default(3),
});
export const lookbook = z.strictObject({
  garmentIds,
  forceRegenerate: z.boolean().optional(),
});
export const wear = z.strictObject({
  ...conditions,
  garmentIds,
  date: z.iso.date().optional(),
  rating: z.int().min(1).max(5).optional(),
});
export const feedback = z
  .strictObject({
    garmentIds,
    verdict: z.enum(["like", "dislike"]),
    reason: z.string().max(500).optional(),
    clashPair: z.tuple([id, id]).optional(),
  })
  .refine(
    (v) =>
      !v.clashPair ||
      (v.clashPair[0] !== v.clashPair[1] &&
        v.clashPair.every((x) => v.garmentIds.includes(x))),
    "Select two different outfit garments",
  );
export function localDate(d: Date) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
function members(c: Connection | QuerySession, ids: string[]) {
  const rows = c.query(
    "MATCH (g:Garment) WHERE g.id IN $ids RETURN g.id AS id,g.slot AS slot,g.available AS available ORDER BY id",
    { ids },
  ).rows as { id: string; slot: string; available: boolean }[];
  if (rows.length !== ids.length)
    throw new HTTPException(404, { message: "Garment not found" });
  return rows;
}
function pairs(rows: { id: string }[]) {
  return rows.flatMap((a, i) =>
    rows.slice(i + 1).map((b) => ({ a: a.id, b: b.id })),
  );
}
type Score = {
  vibe: number;
  color: number;
  fitEase: number;
  proportion: number;
  history: number;
  recencyPenalty: number;
  rainBoost: number;
  context: number;
  total: number;
};
type Ranked = Score & {
  bottomId: string;
  outerwearId: string | null;
  ids: string[];
  layerMatch: number;
  weatherMatches: number;
  occasionMatches: number;
};
export class OutfitService {
  constructor(
    readonly store: RelateStore,
    readonly photoDir = config.photoDir,
  ) {}
  lookbook(input: z.infer<typeof lookbook>) {
    return composeBook(
      this.store,
      this.photoDir,
      input.garmentIds,
      input.forceRegenerate,
    );
  }
  async recommend(input: z.infer<typeof recommendation>) {
    const {
      prompt,
      weather,
      occasion,
      rain,
      anchorGarmentId,
      excludeRecentlyWornDays,
    } = input;
    const queryVector = await embedText(
      [prompt, occasion, weather, rain ? "rain" : "dry"].join(" "),
    );
    const date = new Date();
    date.setDate(date.getDate() - (excludeRecentlyWornDays - 1));
    const cutoff = excludeRecentlyWornDays === 0 ? "9999" : localDate(date);
    const response = await this.store.read(async (conn) => {
      const c = measured(conn);
      const anchor = anchorGarmentId ? members(c, [anchorGarmentId])[0] : null;
      const cypher = recommendQuery(!!anchor, anchor?.slot === "accessory");
      const relaxed =
        anchor?.available === false
          ? ["Anchor garment is currently unavailable (in laundry)"]
          : [];
      const params = {
        queryVector,
        weather,
        occasion,
        rain,
        anchor: anchorGarmentId ?? null,
        cutoff,
        limit: Math.max(45, input.limit * 5),
      };
      const selected: Ranked[] = [];
      const deferred: Ranked[] = [];
      for (
        let offset = 0;
        selected.length < input.limit;
        offset += params.limit
      ) {
        const result = await c.queryAsync(cypher, { ...params, offset });
        for (const { outfit } of result.rows) {
          const row = outfit as Ranked;
          const overlaps = selected.some(
            (other) =>
              row.ids.filter((id) => other.ids.includes(id)).length > 2 ||
              (offset + result.rows.length >= 3 &&
                row.outerwearId !== null &&
                row.outerwearId === other.outerwearId &&
                row.bottomId === other.bottomId),
          );
          if (!overlaps) selected.push(row);
          else if (deferred.length < input.limit) deferred.push(row);
          if (selected.length === input.limit) break;
        }
        if (result.rows.length < params.limit) break;
      }
      selected.push(...deferred.slice(0, input.limit - selected.length));
      const profile = currentProfile(this.photoDir);
      const outfits = [];
      for (const row of selected) {
        const {
          bottomId,
          outerwearId,
          ids,
          layerMatch,
          weatherMatches,
          occasionMatches,
          ...score
        } = row;
        const subgraph = graph(c, ids, true);
        const garments = ids.map(
          (id) => subgraph.nodes.find((n) => n.id === id)!.properties,
        );
        const wantsLayer =
          !["warm", "hot"].includes(weather) &&
          (rain || ["cold", "cool"].includes(weather));
        const matched = [
          "Available top, bottom, and footwear",
          "Compatible top–bottom and bottom–footwear pairings",
          "No flagged clashes",
        ];
        if (
          garments.some((g) => g.slot === "outerwear" || g.slot === "mid_layer")
        )
          matched.push("Measured layering fit");
        if (occasionMatches)
          matched.push(
            `${occasionMatches} of ${ids.length} garments suit ${occasion}`,
          );
        if (weatherMatches)
          matched.push(
            `${weatherMatches} of ${ids.length} garments suit ${weather} weather`,
          );
        if (score.rainBoost) matched.push("Water-resistant outer layer");
        const relaxed = [];
        if (wantsLayer && !layerMatch)
          relaxed.push("No compatible available layer");
        else if (weather === "cold" && layerMatch < 2)
          relaxed.push("No compatible available outerwear");
        if (occasionMatches < ids.length)
          relaxed.push("Partial occasion coverage");
        if (weatherMatches < ids.length)
          relaxed.push("Partial weather coverage");
        const studioKey = lookbookKey(ids);
        const book =
          (profile &&
            cachedBook(
              c,
              ids,
              lookbookKey(ids, profile.mtimeMs),
              this.photoDir,
            )) ||
          cachedBook(c, ids, studioKey, this.photoDir);
        outfits.push({
          swatches: topSwatches(
            garments.map((g) => {
              const color = subgraph.nodes.find(
                (n) =>
                  n.type === "Color" && n.properties.name === g.primaryColor,
              )!.properties;
              return {
                name: String(color.name),
                hex: String(color.hex),
                swatchCode: String(color.swatchCode),
                slot: String(g.slot),
              };
            }),
          ),
          lookbookUrl: book?.lookbookUrl ?? null,
          garmentIds: ids,
          garments,
          score,
          subgraph,
          constraints: {
            matched,
            layerMatch,
            occasionMatches,
            weatherMatches,
            relaxed,
          },
        });
      }
      return {
        outfits,
        cypher,
        relaxed,
        engineMetrics: c.engineMetrics,
      };
    });
    return {
      ...response,
      outfits: await Promise.all(
        response.outfits.map(async (o) => ({
          ...o,
          stylistNote: await generateStylistNote(o.subgraph, prompt),
        })),
      ),
    };
  }
  log(input: z.infer<typeof wear>) {
    return this.store.transaction((c) => this.logInTransaction(c, input));
  }
  logInTransaction(c: Connection, input: z.infer<typeof wear>) {
    const rows = members(c, input.garmentIds);
    const outfitId = randomUUID(),
      wearEventId = randomUUID();
    c.query(
      "CREATE (o:Outfit {id:$outfitId})-[:WORN_ON]->(e:WearEvent {id:$wearEventId,date:$date,occasion:$occasion,weather:$weather,rating:$rating})",
      {
        outfitId,
        wearEventId,
        date: input.date ?? localDate(new Date()),
        occasion: input.occasion,
        weather: input.weather,
        rating: input.rating ?? null,
      },
    );
    c.query(
      "UNWIND $rows AS item MATCH (o:Outfit {id:$outfitId}),(g:Garment {id:item.id}) CREATE (o)-[:INCLUDES {slot:item.slot}]->(g)",
      { rows, outfitId },
    );
    c.query(
      `UNWIND $pairs AS pair MATCH (a:Garment {id:pair.a}),(b:Garment {id:pair.b})
    MERGE (a)-[r:WORN_WITH]-(b)
    WITH r,coalesce(r.ratingCount,CASE WHEN r.avgRating IS NULL THEN 0 ELSE r.count END) AS ratings
    SET r.count=coalesce(r.count,0)+1,r.avgRating=CASE WHEN $rating IS NULL THEN r.avgRating ELSE (coalesce(r.avgRating,0)*ratings+$rating)*1.0/(ratings+1) END,
    r.ratingCount=ratings+CASE WHEN $rating IS NULL THEN 0 ELSE 1 END`,
      { pairs: pairs(rows), rating: input.rating ?? null },
    );
    return { outfitId, wearEventId };
  }
  feedback(input: z.infer<typeof feedback>) {
    return this.store.transaction((c) => this.feedbackInTransaction(c, input));
  }
  feedbackInTransaction(c: Connection, input: z.infer<typeof feedback>) {
    const rows = members(c, input.garmentIds);
    if (input.verdict === "like") {
      c.query(
        `UNWIND $pairs AS pair MATCH (a:Garment {id:pair.a}),(b:Garment {id:pair.b})
     MERGE (a)-[r:USER_LIKES_PAIR]-(b) SET r.count=coalesce(r.count,0)+1`,
        { pairs: pairs(rows) },
      );
    } else {
      const a = rows.find((r) => r.slot === "base_top") ?? rows[0];
      const b =
        rows.find((r) => r.slot === "bottom" && r.id !== a.id) ??
        rows.find((r) => r.id !== a.id)!;
      const [left, right] = input.clashPair ?? [a.id, b.id];
      c.query(
        "MATCH (a:Garment {id:$left}),(b:Garment {id:$right}) MERGE (a)-[r:CLASHES_WITH]-(b) SET r.reason=$reason,r.createdAt=coalesce(r.createdAt,$now)",
        {
          left,
          right,
          reason: input.reason ?? "User preference",
          now: new Date().toISOString(),
        },
      );
    }
    return { verdict: input.verdict };
  }
}
