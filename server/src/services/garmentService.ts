import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { HTTPException } from "hono/http-exception";
import type { ParamValue } from "@relate/relate";
import { config } from "../config.js";
import {
  getStore,
  measured,
  newMetrics,
  type QuerySession,
} from "../db/relate.js";
import {
  GarmentInputSchema,
  type Garment,
  type GarmentInput,
} from "../domain/types.js";
import {
  layersOver,
  proportionPairs,
  pairsWith,
} from "../domain/fitPhysics.js";
import { descriptor } from "../domain/embeddings.js";
import { embedText } from "./aiService.js";
const extensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
export const photoLimit = 10 * 1024 * 1024;
export function validatePhoto(file: File) {
  if (!extensions[file.type] || !file.size || file.size > photoLimit)
    throw new HTTPException(400, {
      message: "Use a JPEG, PNG or WebP image up to 10 MB.",
    });
}
const missing = () => new HTTPException(404, { message: "Garment not found" });
function publicGarment({ embedding, ...garment }: Garment) {
  return garment;
}
export class GarmentService {
  constructor(
    readonly store = getStore(),
    readonly photoDir = config.photoDir,
  ) {}
  async savePhoto(file: File, temp = false) {
    validatePhoto(file);
    await mkdir(this.photoDir, { recursive: true });
    const name =
      (temp ? "draft-" : "") + randomUUID() + "." + extensions[file.type];
    await writeFile(
      join(this.photoDir, name),
      Buffer.from(await file.arrayBuffer()),
      { flag: "wx" },
    );
    return "/photos/" + name;
  }
  async createGarment(input: unknown, file?: File) {
    const data = GarmentInputSchema.parse(input);
    let owned: string | undefined;
    if (file) owned = await this.savePhoto(file);
    else if (data.photoUrl) {
      if (
        !/^\/photos\/draft-[0-9a-f-]{36}\.(jpg|png|webp)$/.test(data.photoUrl)
      )
        throw new HTTPException(400, { message: "Use an analyzed photo URL" });
      const bytes = await readFile(
        join(this.photoDir, data.photoUrl.slice(8)),
      ).catch(() => {
        throw new HTTPException(400, { message: "Analyzed photo missing" });
      });
      const name = randomUUID() + "." + data.photoUrl.split(".").pop();
      await writeFile(join(this.photoDir, name), bytes, { flag: "wx" });
      owned = "/photos/" + name;
    }
    let result;
    try {
      const embedding = await embedText(descriptor(data));
      result = await this.store.transaction((c) =>
        this.save(
          measured(c),
          randomUUID(),
          {
            ...data,
            ...(owned ? { photoUrl: owned } : {}),
          },
          embedding,
        ),
      );
    } catch (e) {
      if (owned) await unlink(join(this.photoDir, owned.slice(8)));
      throw e;
    }
    if (!file && data.photoUrl)
      await unlink(join(this.photoDir, data.photoUrl.slice(8))).catch((e) => {
        if (e.code !== "ENOENT")
          console.error("Could not remove consumed draft photo", e);
      });
    return result;
  }
  async updateGarment(id: string, input: unknown) {
    const patch = GarmentInputSchema.omit({ photoUrl: true })
      .extend({ available: GarmentInputSchema.shape.available.removeDefault() })
      .partial()
      .parse(input);
    const metrics = newMetrics();
    const getGarment = (c: QuerySession) => {
      const garment = c.query(
        "MATCH (g:Garment {id:$id}) RETURN properties(g) AS g",
        { id },
      ).rows[0]?.g as Garment | undefined;
      if (!garment) throw missing();
      return garment;
    };
    const merge = ({ id, embedding, ...attrs }: Garment) =>
      GarmentInputSchema.parse({ ...attrs, ...patch });
    let old = await this.store.read((conn) =>
      getGarment(measured(conn, metrics)),
    );
    for (;;) {
      const target = descriptor(merge(old));
      const embedding =
        descriptor(old) === target && old.embedding
          ? old.embedding
          : await embedText(target);
      const result = await this.store.transaction((conn) => {
        const c = measured(conn, metrics);
        const current = getGarment(c);
        const data = merge(current);
        if (descriptor(data) !== target) return { retry: current } as const;
        return { saved: this.save(c, id, data, embedding) } as const;
      });
      if (result.saved) return result.saved;
      old = result.retry;
    }
  }
  save(c: QuerySession, id: string, data: GarmentInput, embedding: number[]) {
    const garment = { ...data, id, embedding };
    c.query("MERGE (g:Garment {id:$id}) SET g += $garment", { id, garment });
    c.query(
      "MATCH (g:Garment {id:$id})-[r]-() WHERE type(r) IN ['HAS_COLOR','SUITS','WEIGHT_FOR','LAYERS_OVER','PROPORTION_PAIRS','PAIRS_WITH'] DELETE r",
      { id },
    );
    const links = (label: string, type: string, names: string[]) =>
      c.query(
        `UNWIND $names AS name MATCH (g:Garment {id:$id}),(n:${label} {name:name}) MERGE (g)-[:${type}]->(n)`,
        { id, names: [...new Set(names)] },
      );
    links("Color", "HAS_COLOR", [
      data.primaryColor,
      ...(data.secondaryColor ? [data.secondaryColor] : []),
    ]);
    links("Occasion", "SUITS", data.occasions);
    links("WeatherBand", "WEIGHT_FOR", data.weatherBands);
    const colors = c.query(
      "MATCH (a:Color {name:$color})-[r:HARMONIZES_WITH]->(b:Color) RETURN b.name AS name,r.scheme AS scheme,r.strength AS strength",
      { color: data.primaryColor },
    ).rows;
    const batches: Record<
      string,
      { a: string; b: string; props: Record<string, ParamValue> }[]
    > = { LAYERS_OVER: [], PROPORTION_PAIRS: [], PAIRS_WITH: [] };
    const neighbors = new Set<string>();
    for (const { g } of c.query(
      "MATCH (g:Garment) WHERE g.id <> $id RETURN properties(g) AS g",
      { id },
    ).rows) {
      const other = g as Garment;
      const add = (
        type: string,
        a: Garment,
        b: Garment,
        props: Record<string, ParamValue> | null,
      ) => {
        if (props) {
          batches[type].push({ a: a.id, b: b.id, props });
          neighbors.add(other.id);
        }
      };
      for (const [a, b] of [
        [garment, other],
        [other, garment],
      ]) {
        add("LAYERS_OVER", a, b, layersOver(a, b));
        add("PROPORTION_PAIRS", a, b, proportionPairs(a, b));
      }
      const color = colors.find((r) => r.name === other.primaryColor);
      add(
        "PAIRS_WITH",
        garment,
        other,
        pairsWith(
          garment,
          other,
          color
            ? { scheme: String(color.scheme), strength: Number(color.strength) }
            : null,
        ),
      );
    }
    for (const [type, edges] of Object.entries(batches))
      if (edges.length)
        c.query(
          `UNWIND $edges AS e MATCH (a:Garment {id:e.a}),(b:Garment {id:e.b}) CREATE (a)-[r:${type}]->(b) SET r += e.props`,
          { edges },
        );
    return {
      garment: { ...data, id },
      engineMetrics: c.engineMetrics,
      edges: {
        connectedGarments: neighbors.size,
        layersOver: batches.LAYERS_OVER.length,
        proportionPairs: batches.PROPORTION_PAIRS.length,
        pairsWith: batches.PAIRS_WITH.length,
      },
    };
  }
  async list(filters: Record<string, string | boolean> = {}) {
    const predicates: Record<string, string> = {
      slot: "g.slot=$slot",
      available: "g.available=$available",
      color: "(g.primaryColor=$color OR g.secondaryColor=$color)",
      occasion: "$occasion IN g.occasions",
    };
    const where = Object.keys(filters)
      .map((k) => predicates[k])
      .join(" AND ");
    return this.store.read((conn) => {
      const c = measured(conn);
      const rows = c.query(
        `MATCH (g:Garment) ${where ? "WHERE " + where : ""} RETURN properties(g) AS garment ORDER BY g.name`,
        filters,
      ).rows;
      return {
        garments: rows.map((row) => publicGarment(row.garment as Garment)),
        engineMetrics: c.engineMetrics,
      };
    });
  }
  async detail(id: string) {
    return this.store.read((conn) => {
      const c = measured(conn);
      const row = c.query(
        "MATCH (g:Garment {id:$id}) RETURN properties(g) AS garment",
        { id },
      ).rows[0];
      if (!row) throw missing();
      const neighbors = c.query(
        "MATCH (g:Garment {id:$id})-[r]-(n) RETURN type(r) AS type,properties(r) AS properties,coalesce(n.id,n.name) AS neighbor,n.name AS name,n.slot AS slot,elementId(startNode(r))=elementId(g) AS outgoing",
        { id },
      ).rows;
      const wears = c.query(
        "MATCH (:Garment {id:$id})<-[:INCLUDES]-(:Outfit)-[:WORN_ON]->(w:WearEvent) RETURN DISTINCT w.id AS id,w.date AS date,w.occasion AS occasion ORDER BY date DESC",
        { id },
      ).rows;
      return {
        garment: publicGarment(row.garment as Garment),
        neighbors,
        wearCount: wears.length,
        wearHistory: wears,
        engineMetrics: c.engineMetrics,
      };
    });
  }
  async deleteGarment(id: string) {
    const url = await this.store.transaction((c) => {
      const row = c.query(
        "MATCH (g:Garment {id:$id}) RETURN g.photoUrl AS url",
        { id },
      ).rows[0];
      if (!row) throw missing();
      c.query("MATCH (g:Garment {id:$id}) DETACH DELETE g", { id });
      return row.url;
    });
    if (
      typeof url === "string" &&
      /^\/photos\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(url)
    )
      await unlink(join(this.photoDir, url.slice(8))).catch((e) => {
        if (e.code !== "ENOENT") throw e;
      });
  }
}
