export const colors = [
  "black",
  "white",
  "cream",
  "gray",
  "charcoal",
  "navy",
  "indigo",
  "light_blue",
  "olive",
  "forest",
  "tan",
  "camel",
  "brown",
  "burgundy",
  "terracotta",
  "mustard",
] as const;
export type Color = (typeof colors)[number];
const hex = [
  "171717",
  "fafafa",
  "fff3d7",
  "888888",
  "41454a",
  "182b49",
  "37477c",
  "a8c8e5",
  "777846",
  "365644",
  "cab08c",
  "ba935f",
  "644532",
  "742f43",
  "b9684b",
  "c29938",
];
const textileCodes =
  "19-4005 11-0601 11-0604 17-4402 19-4008 19-4024 19-3928 13-4409 17-0627 18-5616 14-1118 16-1220 19-1116 19-1625 16-1453 15-0953".split(
    " ",
  );
const neutrals: Color[] = ["black", "white", "cream", "gray", "charcoal"];
const blues: Color[] = ["navy", "indigo", "light_blue"];
const earth: Color[] = [
  "olive",
  "forest",
  "tan",
  "camel",
  "brown",
  "terracotta",
  "mustard",
];
export const palette = colors.map((name, i) => ({
  name,
  swatchCode: textileCodes[i] + " TCX",
  hex: "#" + hex[i],
  temperature: neutrals.includes(name)
    ? "neutral"
    : blues.includes(name) || name === "forest"
      ? "cool"
      : "warm",
  lightness: ["white", "cream", "tan", "light_blue"].includes(name)
    ? "light"
    : [
          "black",
          "navy",
          "indigo",
          "forest",
          "brown",
          "burgundy",
          "charcoal",
        ].includes(name)
      ? "dark"
      : "mid",
}));
export function harmony(a: Color, b: Color) {
  if (a === b) return { scheme: "monochrome", strength: 0.85 };
  if ([a, b].includes("black") && [a, b].includes("navy")) return null;
  if (neutrals.includes(a) || neutrals.includes(b))
    return { scheme: "neutral_anchor", strength: 0.95 };
  if (earth.includes(a) && earth.includes(b))
    return { scheme: "earth_tone", strength: 0.92 };
  if (blues.includes(a) && blues.includes(b))
    return { scheme: "analogous", strength: 0.9 };
  if (
    (blues.includes(a) && earth.includes(b)) ||
    (blues.includes(b) && earth.includes(a)) ||
    ([a, b].includes("burgundy") &&
      [a, b].some((c) => ["olive", "forest"].includes(c)))
  )
    return { scheme: "complementary", strength: 0.82 };
  return null;
}
