import { getStore } from "./relate.js";
import { palette, harmony } from "../domain/colorTheory.js";
import { occasions, weathers } from "../domain/types.js";
export const vectorDDL =
  "CREATE VECTOR INDEX garment_embed FOR (g:Garment) ON g.embedding WITH [g.slot, g.available]";
export async function initSchema(store = getStore()) {
  await store.transaction((c) => {
    for (const [label, key] of [
      ["Garment", "id"],
      ["Lookbook", "key"],
      ["Color", "name"],
      ["Occasion", "name"],
      ["WeatherBand", "name"],
      ["Outfit", "id"],
      ["WearEvent", "id"],
    ])
      c.query(
        `CREATE CONSTRAINT IF NOT EXISTS FOR (n:${label}) REQUIRE n.${key} IS UNIQUE`,
      );
    if (!c.query("SHOW INDEXES").rows.some((r) => r.name === "garment_embed"))
      c.query(vectorDDL);
    const seed = (label: string, items: Record<string, string | number>[]) =>
      c.query(
        `UNWIND $items AS item MERGE (n:${label} {name:item.name}) SET n += item`,
        { items },
      );
    seed("Color", palette);
    seed(
      "Occasion",
      occasions.map((name, i) => ({ name, formality: [1, 2, 3, 3, 1, 5][i] })),
    );
    seed(
      "WeatherBand",
      weathers.map((name, i) => ({
        name,
        ...(i ? { minC: [0, 5, 15, 22, 29][i] } : {}),
        ...(i < 4 ? { maxC: [4, 14, 21, 28][i] } : {}),
      })),
    );
    for (const a of palette)
      for (const b of palette) {
        const props = harmony(a.name, b.name);
        const clash =
          [a.name, b.name].includes("black") &&
          [a.name, b.name].includes("navy");
        if (!props && !clash) continue;
        c.query(
          `MATCH (a:Color {name:$a}),(b:Color {name:$b}) MERGE (a)-[r:${props ? "HARMONIZES_WITH" : "CLASHES_WITH_COLOR"}]->(b) SET r += $props`,
          {
            a: a.name,
            b: b.name,
            props: props ?? { reason: "Low contrast unless textured" },
          },
        );
      }
  });
}
