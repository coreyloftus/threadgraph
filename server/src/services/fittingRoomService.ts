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
