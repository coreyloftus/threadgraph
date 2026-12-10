import { randomUUID } from "node:crypto";
import { rename, rm } from "node:fs/promises";
import type { ParamValue } from "@relate/relate";
import { getStore, measured, RelateStore } from "../db/relate.js";
import { initSchema } from "../db/schema.js";
import { graph } from "../db/graph.js";
import { catalogQuery } from "../db/queries.js";
import { layerEaseBounds, layersOver } from "../domain/fitPhysics.js";
import { descriptor } from "../domain/embeddings.js";
import {
  GarmentInputSchema,
  type Garment,
  type GarmentInput,
} from "../domain/types.js";
import { embedText } from "./aiService.js";
import { GarmentService } from "./garmentService.js";
import { parseMarketplaceListing } from "./listingParser.js";

export type BuyAdvice = {
  confidence: number;
  verdict: "Strong buy" | "Good fit" | "Borderline" | "Skip — redundant" | "Skip — fit risk";
  missingPiece: boolean;
  reasons: string[];
  cautions: string[];
};

export function scoreBuyConfidence(res: TryOnResult): BuyAdvice {
  const { summary, blockedLayers, closestOwned, garment } = res;
  const reasons: string[] = [];
  const cautions: string[] = [];

  // 1. Outfit leverage (0..40)
  const outfitPts = Math.min(40, Math.round((summary.unlockedOutfits / 240) * 40));
  if (summary.unlockedOutfits >= 180) {
    reasons.push(
      `High versatility: unlocks ${summary.unlockedOutfits} outfits across ${summary.totalConnections} pieces you own.`,
    );
  } else if (summary.unlockedOutfits > 0) {
    reasons.push(
      `Maps to ${summary.totalConnections} pieces in your closet and builds ${summary.unlockedOutfits} outfits.`,
    );
  } else {
    cautions.push("Does not complete a full outfit with your current clean pieces.");
  }

  // 2. Closet gap closure — "is it a missing piece?" (0..28)
  const gapPts = Math.min(28, summary.filledCells.length * 10);
  const missingPiece = summary.filledCells.length > 0;
  if (missingPiece) {
    const sample = summary.filledCells
      .slice(0, 3)
      .map((c) => c.replace("/", " in ") + " weather")
      .join(", ");
    reasons.push(
      `Missing piece: fills ${summary.filledCells.length} closet ${summary.filledCells.length === 1 ? "gap" : "gaps"} (${sample}).`,
    );
  }

  // 3. Physical layering compatibility (0..22)
  let fitPts = 18;
  const totalCompat = summary.layerMatches + blockedLayers.length;
  if (garment.slot === "outerwear" && summary.totalSweaters > 0) {
    const ratio = summary.sweatersFit / summary.totalSweaters;
    fitPts = Math.round(ratio * 22);
    if (summary.sweatersFit === summary.totalSweaters) {
      reasons.push(
        `Clean physical fit over all ${summary.totalSweaters} of your sweaters.`,
      );
    } else if (summary.sweatersFit === 0) {
      cautions.push(
        `Too tight over all ${summary.totalSweaters} sweaters in your closet — try sizing up on the slider.`,
      );
    } else {
      cautions.push(
        `Fits ${summary.sweatersFit} of ${summary.totalSweaters} sweaters; blocked over ${blockedLayers[0]?.name ?? "heavier knits"}.`,
      );
    }
  } else if (totalCompat > 0) {
    fitPts = Math.round((summary.layerMatches / totalCompat) * 22);
    if (summary.layerMatches > 0) {
      reasons.push(
        `Cleanly layers with ${summary.layerMatches} of ${totalCompat} compatible closet pieces.`,
      );
    }
    if (blockedLayers.length > 0) {
      cautions.push(
        `Too tight with ${blockedLayers[0].name}: ${blockedLayers[0].reason}.`,
      );
    }
  }

  // 4. Novelty vs redundancy from Relate's vector index (-24..+14)
  const topTwin = closestOwned[0];
  let noveltyPts = 14;
  if (topTwin && topTwin.similarity >= 0.88) {
    noveltyPts = missingPiece ? -8 : -24;
    cautions.push(
      `Very close to ${topTwin.name} you already own (${Math.round(topTwin.similarity * 100)}% Relate vector match).`,
    );
  } else if (topTwin && topTwin.similarity >= 0.8) {
    noveltyPts = missingPiece ? 4 : -10;
    cautions.push(
      `Overlaps with your ${topTwin.name} (${Math.round(topTwin.similarity * 100)}% similar).`,
    );
  } else if (topTwin) {
    reasons.push(
      `Distinct from your closet (closest piece is ${topTwin.name} at ${Math.round(topTwin.similarity * 100)}% similarity).`,
    );
  }

  const raw = Math.max(5, Math.min(98, outfitPts + gapPts + fitPts + noveltyPts));

  let verdict: BuyAdvice["verdict"];
  if (
    garment.slot === "outerwear" &&
    summary.totalSweaters > 0 &&
    summary.sweatersFit === 0 &&
    summary.unlockedOutfits < 100
  ) {
    verdict = "Skip — fit risk";
  } else if (topTwin && topTwin.similarity >= 0.88 && !missingPiece && raw < 65) {
    verdict = "Skip — redundant";
  } else if (raw >= 74) {
    verdict = "Strong buy";
  } else if (raw >= 54) {
    verdict = "Good fit";
  } else {
    verdict = "Borderline";
  }

  return { confidence: raw, verdict, missingPiece, reasons, cautions };
}

export type LayerMatch = {
  id: string;
  name: string;
  slot: string;
  direction: "over" | "under";
  chestEaseCm: number;
  lengthDeltaCm: number | null;
  reason: string;
};

export type BlockedLayer = {
  id: string;
  name: string;
  slot: string;
  direction: "over" | "under";
  actualEaseCm: number | null;
  minEaseCm: number;
  maxEaseCm: number;
  shortfallCm: number | null;
  reason: string;
};

export type TryOnResult = {
  garment: GarmentInput;
  summary: {
    unlockedOutfits: number;
    layerMatches: number;
    sweatersFit: number;
    totalSweaters: number;
    totalConnections: number;
    filledCells: string[];
  };
  layers: LayerMatch[];
  blockedLayers: BlockedLayer[];
  closestOwned: { id: string; name: string; similarity: number }[];
  sampleOutfits: { pieces: string[]; occasions: string[]; weathers: string[] }[];
  subgraph: ReturnType<typeof graph>;
  receipt: {
    nodesBefore: number;
    nodesInside: number;
    nodesAfter: number;
    edgesBefore: number;
    edgesAfter: number;
    statements: number;
    engineMs: number;
    wallMs: number;
    vectorSeesVirtual: boolean;
    rolledBack: true;
  };
};

export type BorrowedEvaluation = {
  garment: GarmentInput;
  unlockedOutfits: number;
  layerMatches: number;
  sweatersFit: number;
  totalSweaters: number;
  blockedCount: number;
  topBlocked: BlockedLayer[];
  filledCells: string[];
  closestOwned: { id: string; name: string; similarity: number } | null;
  engineMs: number;
};

export type DeclutterCandidate = {
  id: string;
  name: string;
  slot: string;
  primaryColor: string;
  fabric: string;
  wearCount: number;
  connections: number;
  outfitsAffected: number;
  brokenCells: string[];
  overlapWith: { id: string; name: string; similarity: number } | null;
  sellConfidence: number;
  verdict: "Top sell / donate candidate" | "Safe to let go" | "Keep — load-bearing";
  reasons: string[];
};

export type DeclutterResult = {
  candidates: DeclutterCandidate[];
  totalGarments: number;
  totalOutfits: number;
  engineMs: number;
};

export type RemoveSimulation = {
  garmentId: string;
  garmentName: string;
  outfitsBefore: number;
  outfitsAfter: number;
  outfitsLost: number;
  brokenCells: string[];
  safeToSell: boolean;
  receipt: {
    nodesBefore: number;
    nodesInside: number;
    nodesAfter: number;
    engineMs: number;
    rolledBack: true;
  };
};

export type BorrowResult = {
  friendName: string;
  totalFriendPieces: number;
  evaluated: BorrowedEvaluation[];
  myStoreUnchanged: true;
  friendStoreUnchanged: true;
  nodesBefore: number;
  nodesAfter: number;
  edgesBefore: number;
  edgesAfter: number;
  totalWallMs: number;
};

export class FittingRoomService {
  private readonly garments: GarmentService;
  constructor(
    readonly store = getStore(),
    photoDir?: string,
  ) {
    this.garments = new GarmentService(store, photoDir);
  }

  private async counts() {
    const row = (
      await this.store.runQuery(
        "MATCH (n) WITH count(n) AS nodes MATCH ()-[r]->() RETURN nodes, count(r) AS edges",
      )
    ).rows[0] as { nodes: number; edges: number } | undefined;
    return { nodes: Number(row?.nodes ?? 0), edges: Number(row?.edges ?? 0) };
  }

  async tryOn(rawInput: unknown): Promise<TryOnResult> {
    const data = GarmentInputSchema.parse(rawInput);
    const embedding = await embedText(descriptor(data));
    const before = await this.counts();
    const t0 = performance.now();

    const inside = await this.store.transaction(
      async (conn) => {
        const c = measured(conn);
        const existing = c
          .query(
            "MATCH (g:Garment {available: true}) RETURN properties(g) AS g",
          )
          .rows.map((r) => r.g as Garment);

        const existingCells = new Set<string>();
        const existingCatalog = (
          await c.queryAsync(catalogQuery({}), {})
        ).rows as { occasions: string[]; weathers: string[] }[];
        for (const row of existingCatalog)
          for (const o of row.occasions)
            for (const w of row.weathers) existingCells.add(`${o}/${w}`);

        const id = randomUUID();
        const saved = this.garments.save(c, id, data, embedding);

        const nodesInside = Number(
          c.query("MATCH (n) RETURN count(n) AS n").rows[0]?.n ?? 0,
        );

        let catalogRows: {
          ids: string[];
          occasions: string[];
          weathers: string[];
          density: number;
        }[] = [];
        if (data.slot !== "accessory") {
          catalogRows = (
            await c.queryAsync(catalogQuery({ virtualSlot: data.slot }), {
              virtualIds: [id],
            })
          ).rows as typeof catalogRows;
        }

        const uniqueOutfits = new Map<
          string,
          { ids: string[]; occasions: string[]; weathers: string[]; density: number }
        >();
        const newCells = new Set<string>();
        for (const row of catalogRows) {
          const key = JSON.stringify(row.ids);
          if (!uniqueOutfits.has(key)) uniqueOutfits.set(key, row);
          for (const o of row.occasions)
            for (const w of row.weathers) {
              const cell = `${o}/${w}`;
              if (!existingCells.has(cell)) newCells.add(cell);
            }
        }

        const nameById = new Map<string, string>([
          [id, data.name],
          ...existing.map((g) => [g.id, g.name] as const),
        ]);
        const sampleOutfits = [...uniqueOutfits.values()]
          .sort((a, b) => b.density - a.density)
          .slice(0, 3)
          .map((row) => ({
            pieces: row.ids.map((gid) => nameById.get(gid) ?? gid),
            occasions: row.occasions,
            weathers: row.weathers,
          }));

        const outgoing = c
          .query(
            "MATCH (v:Garment {id:$id})-[r:LAYERS_OVER]->(g:Garment {available:true}) RETURN g.id AS id, g.name AS name, g.slot AS slot, r.chestEaseCm AS ease, r.lengthDeltaCm AS lenDelta, r.reason AS reason ORDER BY ease DESC",
            { id },
          )
          .rows.map((r) => ({
            id: String(r.id),
            name: String(r.name),
            slot: String(r.slot),
            direction: "over" as const,
            chestEaseCm: Number(r.ease),
            lengthDeltaCm: r.lenDelta == null ? null : Number(r.lenDelta),
            reason: String(r.reason ?? ""),
          }));

        const incoming = c
          .query(
            "MATCH (g:Garment {available:true})-[r:LAYERS_OVER]->(v:Garment {id:$id}) RETURN g.id AS id, g.name AS name, g.slot AS slot, r.chestEaseCm AS ease, r.lengthDeltaCm AS lenDelta, r.reason AS reason ORDER BY ease DESC",
            { id },
          )
          .rows.map((r) => ({
            id: String(r.id),
            name: String(r.name),
            slot: String(r.slot),
            direction: "under" as const,
            chestEaseCm: Number(r.ease),
            lengthDeltaCm: r.lenDelta == null ? null : Number(r.lenDelta),
            reason: String(r.reason ?? ""),
          }));

        const layers = [...outgoing, ...incoming];
        const connectedLayerIds = new Set(
          layers.map((l) => `${l.direction}:${l.id}`),
        );

        const blockedLayers: BlockedLayer[] = [];
        for (const other of existing) {
          for (const dir of ["over", "under"] as const) {
            const outer = dir === "over" ? data : other;
            const inner = dir === "over" ? other : data;
            const bounds = layerEaseBounds(outer.slot, inner.slot);
            if (!bounds) continue;
            if (connectedLayerIds.has(`${dir}:${other.id}`)) continue;
            const [minEaseCm, maxEaseCm] = bounds;
            if (outer.pitToPitCm == null || inner.pitToPitCm == null) {
              blockedLayers.push({
                id: other.id,
                name: other.name,
                slot: other.slot,
                direction: dir,
                actualEaseCm: null,
                minEaseCm,
                maxEaseCm,
                shortfallCm: null,
                reason: "Missing flat chest measurement",
              });
              continue;
            }
            const actual =
              Math.round((outer.pitToPitCm - inner.pitToPitCm) * 10) / 10;
            const tooTight = actual < minEaseCm;
            const tooLoose = actual > maxEaseCm;
            const shortfallCm = tooTight
              ? Math.round((minEaseCm - actual) * 10) / 10
              : tooLoose
                ? Math.round((actual - maxEaseCm) * 10) / 10
                : null;
            const edgeCheck = layersOver(outer, inner);
            const reason = tooTight
              ? `${actual} cm chest ease (needs ${minEaseCm} cm minimum — ${shortfallCm} cm tight)`
              : tooLoose
                ? `${actual} cm chest ease (exceeds ${maxEaseCm} cm maximum by ${shortfallCm} cm)`
                : edgeCheck === null
                  ? "Hem or sleeve proportions miss layering threshold"
                  : "Blocked by fit check";
            blockedLayers.push({
              id: other.id,
              name: other.name,
              slot: other.slot,
              direction: dir,
              actualEaseCm: actual,
              minEaseCm,
              maxEaseCm,
              shortfallCm,
              reason,
            });
          }
        }
        blockedLayers.sort(
          (a, b) => (a.shortfallCm ?? 99) - (b.shortfallCm ?? 99),
        );

        let vectorSeesVirtual = false;
        let closestOwned: { id: string; name: string; similarity: number }[] =
          [];
        try {
          const vecRows = c.query(
            "MATCH (g:Garment) SEARCH g IN (VECTOR INDEX garment_embed FOR $q WHERE g.available = true AND g.slot = $slot LIMIT 5) SCORE AS s RETURN g.id AS id, g.name AS name, s AS similarity",
            { q: embedding, slot: data.slot },
          ).rows as { id: string; name: string; similarity: number }[];
          vectorSeesVirtual = vecRows.some((r) => r.id === id);
          closestOwned = vecRows
            .filter((r) => r.id !== id)
            .slice(0, 2)
            .map((r) => ({
              id: String(r.id),
              name: String(r.name),
              similarity: Math.round(Number(r.similarity) * 1000) / 1000,
            }));
        } catch {
          /* Fall back to direct cosine similarity when vector index search is unavailable. */
        }
        if (!closestOwned.length) {
          closestOwned = (
            c.query(
              "MATCH (g:Garment {slot:$slot, available:true}) WHERE g.id <> $id RETURN g.id AS id, g.name AS name, vector.similarity.cosine(g.embedding, $q) AS similarity ORDER BY similarity DESC LIMIT 2",
              { id, slot: data.slot, q: embedding },
            ).rows as { id: string; name: string; similarity: number }[]
          ).map((r) => ({
            id: String(r.id),
            name: String(r.name),
            similarity: Math.round(Number(r.similarity) * 1000) / 1000,
          }));
        }

        const neighborIds = c
          .query(
            "MATCH (v:Garment {id:$id})-[:LAYERS_OVER|PROPORTION_PAIRS|PAIRS_WITH]-(g:Garment) RETURN DISTINCT g.id AS id LIMIT 16",
            { id },
          )
          .rows.map((r) => String(r.id));
        const subgraph = graph(c, [id, ...neighborIds]);

        const totalSweaters = existing.filter(
          (g) => g.slot === "mid_layer",
        ).length;
        const sweatersFit = outgoing.filter(
          (l) => l.slot === "mid_layer",
        ).length;

        return {
          nodesInside,
          totalConnections: neighborIds.length,
          unlockedOutfits: uniqueOutfits.size,
          filledCells: [...newCells].sort(),
          sampleOutfits,
          layers,
          blockedLayers,
          closestOwned,
          vectorSeesVirtual,
          subgraph,
          totalSweaters,
          sweatersFit,
          engine: c.engineMetrics,
        };
      },
      { rollback: true },
    );

    const after = await this.counts();
    const wallMs = Math.round((performance.now() - t0) * 10) / 10;

    return {
      garment: data,
      summary: {
        unlockedOutfits: inside.unlockedOutfits,
        layerMatches: inside.layers.length,
        sweatersFit: inside.sweatersFit,
        totalSweaters: inside.totalSweaters,
        totalConnections: inside.totalConnections,
        filledCells: inside.filledCells,
      },
      layers: inside.layers,
      blockedLayers: inside.blockedLayers,
      closestOwned: inside.closestOwned,
      sampleOutfits: inside.sampleOutfits,
      subgraph: inside.subgraph,
      receipt: {
        nodesBefore: before.nodes,
        nodesInside: inside.nodesInside,
        nodesAfter: after.nodes,
        edgesBefore: before.edges,
        edgesAfter: after.edges,
        statements: inside.engine.queries,
        engineMs: Math.round(inside.engine.elapsedMs * 10) / 10,
        wallMs,
        vectorSeesVirtual: inside.vectorSeesVirtual,
        rolledBack: true,
      },
    };
  }

  async evaluateListing(input: {
    description?: string;
    image?: Buffer;
    mimeType?: string;
    filename?: string;
  }) {
    const parsed = await parseMarketplaceListing(input);
    const tryOn = await this.tryOn(parsed.garment);
    const buyAdvice = scoreBuyConfidence(tryOn);
    return {
      source: parsed.source,
      explicitMeasurements: parsed.explicitMeasurements,
      buyAdvice,
      tryOn,
    };
  }

  async declutter(): Promise<DeclutterResult> {
    const t0 = performance.now();
    return this.store.read(async (conn) => {
      const c = measured(conn);
      const garments = c
        .query("MATCH (g:Garment) RETURN properties(g) AS g ORDER BY g.name")
        .rows.map((r) => r.g as Garment);

      const wearRows = c
        .query(
          "MATCH (g:Garment)<-[:INCLUDES]-(:Outfit)-[:WORN_ON]->(w:WearEvent) RETURN g.id AS id, count(DISTINCT w) AS wears",
        )
        .rows as { id: string; wears: number }[];
      const wearMap = new Map(wearRows.map((r) => [String(r.id), Number(r.wears)]));

      const degreeRows = c
        .query(
          "MATCH (g:Garment) OPTIONAL MATCH (g)-[r:LAYERS_OVER|PROPORTION_PAIRS|PAIRS_WITH]-(:Garment) RETURN g.id AS id, count(DISTINCT r) AS deg",
        )
        .rows as { id: string; deg: number }[];
      const degMap = new Map(degreeRows.map((r) => [String(r.id), Number(r.deg)]));

      const catalog = (await c.queryAsync(catalogQuery({}), {})).rows as {
        ids: string[];
        occasions: string[];
        weathers: string[];
      }[];

      const uniqueOutfits = new Map<
        string,
        { ids: string[]; cells: string[] }
      >();
      const cellTotals = new Map<string, number>();
      for (const row of catalog) {
        const key = JSON.stringify(row.ids);
        if (uniqueOutfits.has(key)) continue;
        const cells: string[] = [];
        for (const o of row.occasions)
          for (const w of row.weathers) {
            const cell = `${o}/${w}`;
            cells.push(cell);
            cellTotals.set(cell, (cellTotals.get(cell) ?? 0) + 1);
          }
        uniqueOutfits.set(key, { ids: row.ids, cells });
      }

      const candidates: DeclutterCandidate[] = [];
      for (const g of garments) {
        const peers = c
          .query(
            "MATCH (o:Garment {slot:$slot}) WHERE o.id <> $id RETURN o.id AS id, o.name AS name, vector.similarity.cosine(o.embedding, $q) AS sim ORDER BY sim DESC LIMIT 1",
            { slot: g.slot, id: g.id, q: g.embedding },
          )
          .rows as { id: string; name: string; sim: number }[];
        const topPeer = peers[0]
          ? {
              id: String(peers[0].id),
              name: String(peers[0].name),
              similarity: Math.round(Number(peers[0].sim) * 1000) / 1000,
            }
          : null;

        let outfitsAffected = 0;
        const cellHits = new Map<string, number>();
        for (const outfit of uniqueOutfits.values()) {
          if (!outfit.ids.includes(g.id)) continue;
          outfitsAffected++;
          for (const cell of outfit.cells)
            cellHits.set(cell, (cellHits.get(cell) ?? 0) + 1);
        }

        const brokenCells: string[] = [];
        for (const [cell, hit] of cellHits.entries()) {
          if (hit >= (cellTotals.get(cell) ?? 0)) brokenCells.push(cell);
        }
        brokenCells.sort();

        const wearCount = wearMap.get(g.id) ?? 0;
        const connections = degMap.get(g.id) ?? 0;
        const sim = topPeer?.similarity ?? 0;
        const totalOutfits = Math.max(1, uniqueOutfits.size);
        const outfitShare = outfitsAffected / totalOutfits;

        // Higher score = stronger sell/donate candidate
        let score = 20;
        if (sim >= 0.8) score += 34;
        else if (sim >= 0.7) score += 24;
        else if (sim >= 0.6) score += 12;

        if (brokenCells.length === 0) score += 22;
        else score -= brokenCells.length * 25;

        if (wearCount === 0) score += 16;
        else score -= Math.min(18, wearCount * 8);

        if (outfitShare < 0.08) score += 12;
        else if (outfitShare > 0.35) score -= 18;

        const sellConfidence = Math.max(5, Math.min(96, Math.round(score)));
        const verdict: DeclutterCandidate["verdict"] =
          brokenCells.length > 0
            ? "Keep — load-bearing"
            : sellConfidence >= 68
              ? "Top sell / donate candidate"
              : sellConfidence >= 45
                ? "Safe to let go"
                : "Keep — load-bearing";

        const reasons: string[] = [];
        if (topPeer) {
          reasons.push(
            `${Math.round(sim * 100)}% similar to your ${topPeer.name} (same category).`,
          );
        }
        if (brokenCells.length === 0) {
          reasons.push(
            "Removing it leaves zero occasion–weather coverage gaps.",
          );
        } else {
          reasons.push(
            `Load-bearing: only piece covering ${brokenCells.map((x) => x.replace("/", " in ") + " weather").join(", ")}.`,
          );
        }
        reasons.push(
          wearCount === 0
            ? "0 wears logged in your wear history."
            : `Worn ${wearCount} ${wearCount === 1 ? "time" : "times"} recently.`,
        );

        candidates.push({
          id: g.id,
          name: g.name,
          slot: g.slot,
          primaryColor: g.primaryColor,
          fabric: g.fabric,
          wearCount,
          connections,
          outfitsAffected,
          brokenCells,
          overlapWith: topPeer,
          sellConfidence,
          verdict,
          reasons,
        });
      }

      candidates.sort(
        (a, b) =>
          b.sellConfidence - a.sellConfidence ||
          a.brokenCells.length - b.brokenCells.length,
      );

      return {
        candidates,
        totalGarments: garments.length,
        totalOutfits: uniqueOutfits.size,
        engineMs: Math.round((performance.now() - t0) * 10) / 10,
      };
    });
  }

  async simulateRemoval(garmentId: string): Promise<RemoveSimulation> {
    const before = await this.counts();
    const res = await this.store.transaction(
      async (conn) => {
        const c = measured(conn);
        const found = c.query(
          "MATCH (g:Garment {id:$id}) RETURN g.name AS name",
          { id: garmentId },
        ).rows[0];
        if (!found) throw new Error("Garment not found");

        const beforeRows = (await c.queryAsync(catalogQuery({}), {})).rows as {
          ids: string[];
          occasions: string[];
          weathers: string[];
        }[];
        const outfitsBefore = new Set(
          beforeRows.map((r) => JSON.stringify(r.ids)),
        ).size;
        const cellsBefore = new Set<string>();
        for (const r of beforeRows)
          for (const o of r.occasions)
            for (const w of r.weathers) cellsBefore.add(`${o}/${w}`);

        // Speculative DETACH DELETE inside rolled-back transaction
        c.query("MATCH (g:Garment {id:$id}) DETACH DELETE g", { id: garmentId });
        const nodesInside = Number(
          c.query("MATCH (n) RETURN count(n) AS n").rows[0]?.n ?? 0,
        );

        const afterRows = (await c.queryAsync(catalogQuery({}), {})).rows as {
          ids: string[];
          occasions: string[];
          weathers: string[];
        }[];
        const outfitsAfter = new Set(
          afterRows.map((r) => JSON.stringify(r.ids)),
        ).size;
        const cellsAfter = new Set<string>();
        for (const r of afterRows)
          for (const o of r.occasions)
            for (const w of r.weathers) cellsAfter.add(`${o}/${w}`);

        const brokenCells = [...cellsBefore]
          .filter((cell) => !cellsAfter.has(cell))
          .sort();

        return {
          garmentName: String(found.name),
          outfitsBefore,
          outfitsAfter,
          outfitsLost: Math.max(0, outfitsBefore - outfitsAfter),
          brokenCells,
          nodesInside,
          engineMs: Math.round(c.engineMetrics.elapsedMs * 10) / 10,
        };
      },
      { rollback: true },
    );
    const after = await this.counts();

    return {
      garmentId,
      garmentName: res.garmentName,
      outfitsBefore: res.outfitsBefore,
      outfitsAfter: res.outfitsAfter,
      outfitsLost: res.outfitsLost,
      brokenCells: res.brokenCells,
      safeToSell: res.brokenCells.length === 0,
      receipt: {
        nodesBefore: before.nodes,
        nodesInside: res.nodesInside,
        nodesAfter: after.nodes,
        engineMs: res.engineMs,
        rolledBack: true,
      },
    };
  }

  async borrowFromStore(
    friendPath: string,
    friendName: string,
  ): Promise<BorrowResult> {
    const t0 = performance.now();
    const before = await this.counts();
    const friendStore = new RelateStore(friendPath, { readOnly: true });
    let friendGarments: GarmentInput[] = [];
    try {
      const rows = (
        await friendStore.runQuery(
          "MATCH (g:Garment) RETURN properties(g) AS g ORDER BY g.slot, g.name",
        )
      ).rows as { g: Record<string, unknown> }[];
      for (const { g } of rows) {
        const {
          id: _id,
          embedding: _emb,
          photoUrl: _photo,
          ...rest
        } = g;
        const parsed = GarmentInputSchema.safeParse({
          ...rest,
          available: true,
        });
        if (parsed.success) friendGarments.push(parsed.data);
      }
    } finally {
      await friendStore.close();
    }

    const evaluated: BorrowedEvaluation[] = [];
    for (const garment of friendGarments) {
      const res = await this.tryOn(garment);
      evaluated.push({
        garment,
        unlockedOutfits: res.summary.unlockedOutfits,
        layerMatches: res.summary.layerMatches,
        sweatersFit: res.summary.sweatersFit,
        totalSweaters: res.summary.totalSweaters,
        blockedCount: res.blockedLayers.length,
        topBlocked: res.blockedLayers.slice(0, 2),
        filledCells: res.summary.filledCells,
        closestOwned: res.closestOwned[0] ?? null,
        engineMs: res.receipt.engineMs,
      });
    }
    evaluated.sort(
      (a, b) =>
        b.unlockedOutfits - a.unlockedOutfits ||
        b.layerMatches - a.layerMatches,
    );

    const after = await this.counts();
    return {
      friendName,
      totalFriendPieces: friendGarments.length,
      evaluated,
      myStoreUnchanged: true,
      friendStoreUnchanged: true,
      nodesBefore: before.nodes,
      nodesAfter: after.nodes,
      edgesBefore: before.edges,
      edgesAfter: after.edges,
      totalWallMs: Math.round((performance.now() - t0) * 10) / 10,
    };
  }

  async exportLiveBundle(destination: string) {
    const temp = destination + "-" + randomUUID() + ".rl";
    const dst = new RelateStore(temp);
    try {
      await initSchema(dst);
      await this.store.read((c) =>
        dst.transaction((d) => {
          d.query("MATCH (n) DETACH DELETE n");
          const ident = (s: string) => "`" + s.replaceAll("`", "``") + "`";
          const nodes = c.query(
            "MATCH (n) RETURN elementId(n) AS id,labels(n) AS labels,properties(n) AS p",
          ).rows;
          for (const n of nodes)
            d.query(
              "CREATE (n:" +
                (n.labels as string[]).map(ident).join(":") +
                ") SET n=$p,n._exportId=$id",
              { p: n.p as ParamValue, id: String(n.id) },
            );
          const edges = c.query(
            "MATCH (a)-[r]->(b) RETURN elementId(a) AS a,elementId(b) AS b,type(r) AS t,properties(r) AS p",
          ).rows;
          for (const e of edges)
            d.query(
              "MATCH (a {_exportId:$a}),(b {_exportId:$b}) CREATE (a)-[r:" +
                ident(String(e.t)) +
                "]->(b) SET r=$p",
              { a: String(e.a), b: String(e.b), p: e.p as ParamValue },
            );
          d.query("MATCH (n) REMOVE n._exportId");
        }),
      );
      await dst.close();
      await rename(temp, destination);
    } finally {
      await dst.close().catch(() => {});
      await rm(temp, { force: true });
    }
  }
}
