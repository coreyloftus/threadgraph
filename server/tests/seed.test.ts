import { test, expect } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { RelateStore } from "../src/db/relate.js";
import {
  OutfitService,
  localDate,
  recommendation,
} from "../src/services/outfitService.js";
import { seedDemo } from "../src/services/seedService.js";
import { initSchema } from "../src/db/schema.js";
import { exportBundle } from "../src/scripts/exportBundle.js";
test("seeded fit chains and proportions survive single-file export", async () => {
  const dir = await mkdtemp(join(tmpdir(), "threadgraph-seed-")),
    source = join(dir, "wardrobe"),
    bundle = join(dir, "demo.rl");
  try {
    const store = new RelateStore(source);
    try {
      await initSchema(store);
      await seedDemo(store, join(dir, "photos"));
      const { outfits } = await new OutfitService(store).recommend(
        recommendation.parse({
          prompt: "rainy autumn coffee date",
          occasion: "date_night",
          weather: "cool",
          rain: true,
        }),
      );
      expect(outfits).toHaveLength(3);
      outfits.forEach((o, i) => {
        for (const prev of outfits.slice(0, i)) {
          expect(
            o.garmentIds.filter((id) => prev.garmentIds.includes(id)).length,
          ).toBeLessThanOrEqual(2);
          const signature = (g: typeof o) =>
            g.garments
              .filter((p) => p.slot === "bottom" || p.slot === "outerwear")
              .map((p) => p.id)
              .join(",");
          expect(signature(o)).not.toBe(signature(prev));
        }
      });
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      expect(
        (
          await store.runQuery(
            "MATCH (w:WearEvent) RETURN max(w.date) AS latest",
          )
        ).rows[0].latest,
      ).toBe(localDate(yesterday));
    } finally {
      await store.close();
    }
    await exportBundle(source, bundle);
    const db = new RelateStore(bundle);
    try {
      const count = async (pattern: string) =>
        Number(
          (await db.runQuery("MATCH " + pattern + " RETURN count(*) AS n"))
            .rows[0].n,
        );
      expect(await count("(g:Garment)")).toBe(24);
      expect(await count("(:WearEvent)")).toBe(6);
      expect(await count("()-[:CLASHES_WITH]->()")).toBe(1);
      expect(await count("()-[:LAYERS_OVER]->()")).toBeGreaterThan(20);
      expect(
        await count(
          "(:Garment {slot:'outerwear'})-[:LAYERS_OVER]->(:Garment {slot:'mid_layer'})-[:LAYERS_OVER]->(:Garment {slot:'base_top'})",
        ),
      ).toBeGreaterThan(0);
      expect(
        await count(
          "(:Garment {category:'harrington'})-[:LAYERS_OVER]->(:Garment {category:'hoodie'})",
        ),
      ).toBe(0);
      expect(
        await count(
          "(:Garment {category:'harrington'})-[:PROPORTION_PAIRS {silhouetteRule:'rule-of-thirds high-rise balance'}]->(:Garment {category:'chinos'})",
        ),
      ).toBe(1);
    } finally {
      await db.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("formats the local calendar day for late evening wear events", () => {
  expect(localDate(new Date(2026, 10, 30, 23, 59))).toBe("2026-11-30");
});
