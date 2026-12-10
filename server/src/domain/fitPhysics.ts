import type { GarmentInput as G } from "./types.js";
import { harmony } from "./colorTheory.js";
const relaxed = (g: G) => g.fit === "relaxed" || g.fit === "oversized";
const top = (g: G) => ["mid_layer", "base_top", "outerwear"].includes(g.slot);
export function layerEaseBounds(
  outerSlot: G["slot"],
  innerSlot: G["slot"],
): readonly [number, number, number, number] | null {
  if (outerSlot === "mid_layer" && innerSlot === "base_top")
    return [1.5, 10, 2.5, 6];
  if (outerSlot === "outerwear" && innerSlot === "mid_layer")
    return [2.5, 12, 4, 8];
  if (outerSlot === "outerwear" && innerSlot === "base_top")
    return [3, 14, 3, 14];
  return null;
}
export function layersOver(outer: G, inner: G) {
  const bounds = layerEaseBounds(outer.slot, inner.slot);
  if (!bounds || outer.pitToPitCm == null || inner.pitToPitCm == null)
    return null;
  const ease = outer.pitToPitCm - inner.pitToPitCm;
  const chestEaseCm = Math.round(ease * 10) / 10;
  if (ease < bounds[0] || ease > bounds[1]) return null;
  let score = ease >= bounds[2] && ease <= bounds[3] ? 1 : 0.78;
  const reasons = [`+${chestEaseCm}cm pit-to-pit ease`];
  const lengthDelta =
    outer.lengthCm != null && inner.lengthCm != null
      ? outer.lengthCm - inner.lengthCm
      : null;
  const lengthDeltaCm =
    lengthDelta === null ? null : Math.round(lengthDelta * 10) / 10;
  if (lengthDelta != null) {
    if (lengthDelta >= -5 && lengthDelta <= 18)
      reasons.push(`clean hem framing (${lengthDeltaCm}cm)`);
    if (
      lengthDelta < -7 &&
      !relaxed(outer) &&
      !outer.styleTags.includes("streetwear")
    ) {
      score -= 0.25;
      reasons.push("inner hem extends below jacket");
    }
  }
  const sleeveDeltaCm =
    outer.sleeveCm != null && inner.sleeveCm != null
      ? outer.sleeveCm - inner.sleeveCm
      : null;
  if (sleeveDeltaCm != null && sleeveDeltaCm < -2) {
    score -= 0.15;
    reasons.push("inner sleeves extend past cuffs");
  }
  return score >= 0.45
    ? {
        chestEaseCm,
        lengthDeltaCm,
        sleeveDeltaCm,
        score,
        reason: reasons.join("; "),
      }
    : null;
}
export function proportionPairs(a: G, b: G) {
  if (!top(a) || b.slot !== "bottom") return null;
  const hem = b.hemOpeningCm,
    rise = b.riseCm,
    length = a.lengthCm;
  let score = 0.75,
    silhouetteRule = "classic proportions";
  if (rise != null && rise >= 29 && length != null && length <= 66) {
    score = 0.95;
    silhouetteRule = "rule-of-thirds high-rise balance";
  } else if (
    (a.fit === "slim" && hem != null && hem >= 25) ||
    (length != null &&
      length >= 76 &&
      rise != null &&
      rise < 25 &&
      hem != null &&
      hem < 16)
  ) {
    score = 0.45;
    silhouetteRule = "extreme volume contrast";
  } else if (relaxed(a) && hem != null && hem >= 20) {
    score = 0.88;
    silhouetteRule = "balanced relaxed drape";
  } else if (
    (a.fit === "slim" && relaxed(b)) ||
    (relaxed(a) && hem != null && hem >= 16 && hem <= 19)
  ) {
    score = 0.9;
    silhouetteRule = "contrasting volume";
  }
  return {
    score,
    silhouetteRule,
    reason: `${silhouetteRule} (${a.fit} top, ${b.fit} bottom)`,
  };
}
export function pairsWith(
  a: G,
  b: G,
  color = harmony(a.primaryColor, b.primaryColor),
) {
  const slots = [a.slot, b.slot];
  const compatible =
    (slots.includes("bottom") && slots.some((s) => s !== "bottom")) ||
    (slots.includes("accessory") &&
      slots.some((s) => s === "base_top" || s === "outerwear"));
  const formalityDelta = Math.abs(a.formality - b.formality);
  const bold = (g: G) => g.pattern === "graphic" || g.pattern === "plaid";
  if (!compatible || !color || formalityDelta >= 3 || (bold(a) && bold(b)))
    return null;
  const proportion = proportionPairs(a, b) ?? proportionPairs(b, a);
  const score =
    0.55 * color.strength +
    0.35 * (formalityDelta <= 1 ? 1 : 0.65) +
    0.1 * (proportion?.score ?? 0);
  return {
    score,
    colorScheme: color.scheme,
    formalityDelta,
    patternOk: true,
    reasons: [
      color.scheme,
      formalityDelta <= 1 ? "aligned formality" : "smart-casual contrast",
      ...(proportion ? [proportion.reason] : []),
    ],
  };
}
