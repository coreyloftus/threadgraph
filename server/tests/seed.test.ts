import { test, expect } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { RelateStore } from "../src/db/relate.js";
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
