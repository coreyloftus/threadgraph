import { createHash } from "node:crypto";
import type { GarmentInput } from "./types.js";
import { palette } from "./colorTheory.js";
export function descriptor(g: GarmentInput) {
  return [
    g.name,
    g.slot,
    g.category,
    g.primaryColor,
    g.secondaryColor,
    palette.find((c) => c.name === g.primaryColor)?.temperature,
    g.fabric,
    g.fabricWeight,
    g.fit,
    g.pattern,
    "formality_" + g.formality,
    ...g.styleTags,
    ...g.occasions,
    ...g.weatherBands,
  ]
    .filter(Boolean)
    .join(" ");
}
export function normalizeVector(values: number[]) {
  const norm = Math.hypot(...values);
  if (values.length !== 256 || !Number.isFinite(norm) || norm === 0)
    throw new Error("Invalid embedding");
  return values.map((n) => n / norm);
}
export function deterministicEmbed(text: string) {
  const v = Array<number>(256).fill(0);
  for (const token of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [
    "unknown",
  ]) {
    const hash = createHash("sha256").update(token).digest();
    v[hash[0]] += hash[1] % 2 ? 1 : -1;
  }
  if (!v.some(Boolean)) v[0] = 1;
  return normalizeVector(v);
}
