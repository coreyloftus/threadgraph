import { join } from "node:path";
import { root } from "../config.js";
import { RelateStore } from "../db/relate.js";
import { initSchema } from "../db/schema.js";
import { seedDemo } from "../services/seedService.js";
const path = join(root, "data/wardrobe");
const store = new RelateStore(path);
try {
  await store.transaction((c) => {
    c.query("MATCH (n) DETACH DELETE n");
  });
  await initSchema(store);
  const stats = await seedDemo(store);
  console.log({ ...stats.rows[0], countQueryMs: stats.elapsedMs });
} finally {
  await store.close();
}
