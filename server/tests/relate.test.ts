import { expect, it } from "vitest";
import { RelateStore } from "../src/db/relate.js";
import { initSchema } from "../src/db/schema.js";
it("seeds once and ranks available garments inside Relate", async () => {
  const store = new RelateStore(":memory:");
  try {
    await initSchema(store);
    await initSchema(store);
    expect(
      (await store.runQuery("MATCH (c:Color) RETURN count(c) AS n")).rows,
    ).toEqual([{ n: 16 }]);
    const v = Array.from({ length: 256 }, (_, i) => (i === 0 ? 1 : 0));
    await Promise.all(
      [true, false].map((available) =>
        store.runQuery(
          "CREATE (:Garment {id:$id,embedding:$v,slot:'base_top',available:$available})",
          { v, id: String(available), available },
          { write: true },
        ),
      ),
    );
    const result = await store.runQuery(
      "MATCH (g:Garment) SEARCH g IN (VECTOR INDEX garment_embed FOR $v WHERE g.available = true LIMIT 20) SCORE AS similarity RETURN g.id AS id, similarity",
      { v },
    );
    expect(result.rows).toEqual([
      { id: "true", similarity: expect.closeTo(1) },
    ]);
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(
      (await store.runQuery("RETURN 9007199254740993 AS n")).rows[0].n,
    ).toBe("9007199254740993");
  } finally {
    await store.close();
  }
});

it("normalizes transaction results and preserves the original rollback error", async () => {
  const store = new RelateStore(":memory:");
  try {
    expect(
      await store.transaction(
        (c) => c.query("RETURN 9007199254740993 AS n").rows,
      ),
    ).toEqual([{ n: "9007199254740993" }]);
    await expect(
      store.transaction((c) => {
        c.rollback();
        throw new Error("operation failed");
      }),
    ).rejects.toThrow("operation failed");
    await store.withWriteLock(async () => {
      expect(await store.read((c) => c.query("RETURN 1 AS n").rows)).toEqual([
        { n: 1 },
      ]);
    });
  } finally {
    await store.close();
  }
});
