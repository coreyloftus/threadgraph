import { existsSync } from "node:fs";
import { lookbookKey, recordBook, cachedBook } from "./lookbookService.js";
import { mkdir, writeFile } from "node:fs/promises";
import { join, basename } from "node:path";
import { config } from "../config.js";
import { measured, type RelateStore } from "../db/relate.js";
import { demoGarments } from "./demoCatalog.js";
import { flatLay } from "./flatLay.js";
import { descriptor } from "../domain/embeddings.js";
import { embedText } from "./aiService.js";
import { GarmentService } from "./garmentService.js";
import { localDate, OutfitService } from "./outfitService.js";
export async function seedDemo(store: RelateStore, photoDir = config.photoDir) {
  const garments = new GarmentService(store, photoDir),
    outfits = new OutfitService(store);
  await mkdir(photoDir, { recursive: true });
  for (const g of demoGarments)
    await writeFile(join(photoDir, basename(g.photoUrl!)), flatLay(g), {
      flag: "wx",
    }).catch((e) => {
      if (e.code !== "EEXIST") throw e;
    });
  const id = (i: number) => "demo-" + demoGarments[i].category + "-" + i;
  const embeddings: number[][] = [];
  for (const g of demoGarments) embeddings.push(await embedText(descriptor(g)));
  await store.transaction((conn) => {
    const c = measured(conn);
    demoGarments.forEach((g, i) => garments.save(c, id(i), g, embeddings[i]));
    const sets = [
      [4, 9, 10, 16, 20],
      [1, 9, 13, 17, 20],
      [2, 7, 10, 17, 20],
    ];
    sets.forEach((indices, i) => {
      const name = "demo-outfit-" + (i + 1) + ".png",
        ids = indices.map(id),
        key = lookbookKey(ids);
      if (
        existsSync(join(photoDir, "lookbooks", name)) &&
        !cachedBook(c, ids, key, photoDir)
      )
        recordBook(c, ids, key, "/photos/lookbooks/" + name, "demo", "studio");
    });
    const history = [
      [0, 6, 14, 19],
      [2, 7, 15, 21],
      [1, 10, 17, 20],
      [5, 12, 15, 19],
      [3, 9, 16, 21],
      [4, 11, 16, 20],
    ];
    for (const [i, pieces] of history.entries()) {
      const date = new Date();
      date.setDate(date.getDate() - [1, 2, 5, 7, 10, 13][i]);
      outfits.logInTransaction(conn, {
        garmentIds: pieces.map(id),
        occasion: i % 2 ? "work" : "casual",
        weather: "cool",
        date: localDate(date),
        rating: 4,
      });
    }
    outfits.feedbackInTransaction(conn, {
      garmentIds: [id(8), id(16)],
      verdict: "dislike",
      reason: "Prefer the zip hoodie with denim.",
    });
  });
  return store.runQuery(
    "MATCH (n) WITH count(n) AS nodes MATCH ()-[r]->() RETURN nodes,count(r) AS edges",
  );
}
