import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile, rename, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import sharp from "sharp";
import { HTTPException } from "hono/http-exception";
import {
  measured,
  newMetrics,
  type QuerySession,
  type RelateStore,
} from "../db/relate.js";
import { config } from "../config.js";
import { currentProfile } from "../routes/profile.js";
import { generateLookbookImage, type Textile } from "./aiService.js";
import { MeasurementsSchema, type Garment } from "../domain/types.js";

export function lookbookKey(ids: string[], mtime?: number) {
  return createHash("sha256")
    .update(
      [...ids].sort().join("|") +
        (mtime === undefined ? "|studio" : "|user:" + mtime),
    )
    .digest("hex")
    .slice(0, 16);
}
const order = [
  "outerwear",
  "mid_layer",
  "base_top",
  "bottom",
  "footwear",
  "accessory",
];
export function outfitTextiles(c: QuerySession, ids: string[]) {
  const rows = c.query(
    "MATCH (g:Garment)-[:HAS_COLOR]->(color:Color) WHERE g.id IN $ids AND color.name=g.primaryColor RETURN properties(g) AS garment,color.hex AS hex,color.swatchCode AS swatchCode",
    { ids },
  ).rows as unknown as { garment: Garment; hex: string; swatchCode: string }[];
  if (rows.length !== ids.length)
    throw new HTTPException(404, {
      message: "Garment or primary color missing",
    });
  rows.sort(
    (a, b) => order.indexOf(a.garment.slot) - order.indexOf(b.garment.slot),
  );
  const swatches = topSwatches(
    rows.map(({ garment, hex, swatchCode }) => ({
      name: garment.primaryColor,
      slot: garment.slot,
      hex,
      swatchCode,
    })),
  );
  return { rows, swatches };
}
export function topSwatches(colors: Textile[]) {
  const sorted = [...colors].sort(
    (a, b) => order.indexOf(a.slot) - order.indexOf(b.slot),
  );
  return sorted
    .filter((s, i) => sorted.findIndex((c) => c.name === s.name) === i)
    .slice(0, 4);
}
export function cachedBook(
  c: QuerySession,
  ids: string[],
  key: string,
  dir: string,
) {
  const row = c.query(
    "MATCH (lb:Lookbook {key:$key})-[:DEPICTS]->(g:Garment) RETURN lb.photoUrl AS url, lb.source AS source, collect(g.id) AS ids",
    { key },
  ).rows[0];
  if (
    typeof row?.url !== "string" ||
    !/^\/photos\/lookbooks\/[\w-]+\.png$/.test(row.url) ||
    !Array.isArray(row.ids) ||
    row.ids.length !== ids.length ||
    !ids.every((id) => (row.ids as string[]).includes(id)) ||
    !existsSync(join(dir, "lookbooks", basename(row.url)))
  )
    return null;
  return { lookbookUrl: row.url, source: String(row.source), cached: true };
}
export function recordBook(
  c: QuerySession,
  ids: string[],
  key: string,
  photoUrl: string,
  source: string,
  model: string,
) {
  c.query(
    "MERGE (lb:Lookbook {key:$key}) SET lb.photoUrl=$photoUrl, lb.source=$source, lb.model=$model, lb.createdAt=$now",
    { key, photoUrl, source, model, now: new Date().toISOString() },
  );
  c.query(
    "UNWIND $ids AS id MATCH (g:Garment {id:id}),(lb:Lookbook {key:$key}) MERGE (lb)-[:DEPICTS]->(g)",
    { ids, key },
  );
}
export async function composeBook(
  store: RelateStore,
  dir: string,
  ids: string[],
  force = false,
) {
  const profile = currentProfile(dir);
  const key = lookbookKey(ids, profile?.mtimeMs);
  const engineMetrics = newMetrics();
  const { hit, rows, swatches } = await store.read((conn) => {
    const c = measured(conn, engineMetrics);
    const hit = !force && cachedBook(c, ids, key, dir);
    return { hit, ...outfitTextiles(c, ids) };
  });
  if (hit) return { ...hit, swatches, engineMetrics };
  const result = await generateLookbookImage({
    swatches: swatches.slice(0, 3),
    garments: rows.map(({ garment: g, hex, swatchCode }) => ({
      name: g.name,
      slot: g.slot,
      category: g.category,
      fabric: g.fabric,
      pattern: g.pattern,
      fit: g.fit,
      primaryColor: g.primaryColor,
      hex,
      swatchCode,
      measurements: Object.fromEntries(
        Object.keys(MeasurementsSchema.shape)
          .filter((k) => k in g)
          .map((k) => [k, g[k as keyof Garment]]),
      ),
      photoPath:
        g.photoUrl &&
        /^\/photos\/(?!profile\.)[\w-]+\.(png|jpe?g|webp)$/i.test(g.photoUrl)
          ? join(dir, basename(g.photoUrl))
          : undefined,
    })),
    profile: profile
      ? { buffer: readFileSync(profile.path), mimeType: profile.mimeType }
      : undefined,
  });
  const png = result.ok
    ? await sharp(result.buffer)
        .png()
        .toBuffer()
        .catch(() => null)
    : null;
  if (png) {
    const folder = join(dir, "lookbooks"),
      name = "lb-" + key + ".png",
      url = "/photos/lookbooks/" + name;
    await mkdir(folder, { recursive: true });
    const temp = join(folder, randomUUID() + ".tmp");
    try {
      await writeFile(temp, png, { flag: "wx" });
      await store.transaction(async (conn) => {
        const c = measured(conn, engineMetrics);
        outfitTextiles(c, ids);
        recordBook(c, ids, key, url, "gemini", config.geminiImageModel);
        await rename(temp, join(folder, name));
      });
    } finally {
      await rm(temp, { force: true });
    }
    return {
      lookbookUrl: url,
      cached: false,
      source: "gemini",
      swatches,
      engineMetrics,
    };
  }
  const message = !result.ok
    ? result.reason === "offline"
      ? "Showing instant Relate swatch lookbook (set GEMINI_API_KEY to generate photorealistic try-on lookbooks)"
      : `Gemini image failed: ${result.error ?? "unknown error"}`
    : "Gemini returned an unreadable image.";
  const fallback = await store.read((conn) => {
    const c = measured(conn, engineMetrics);
    return (
      cachedBook(c, ids, key, dir) ??
      cachedBook(c, ids, lookbookKey(ids), dir)
    );
  });
  if (fallback) return { ...fallback, swatches, engineMetrics, message };
  return {
    lookbookUrl: null,
    cached: false,
    source: "swatch_card",
    swatches,
    engineMetrics,
    message,
  };
}
