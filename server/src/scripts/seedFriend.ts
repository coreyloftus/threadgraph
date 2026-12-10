import { randomUUID } from "node:crypto";
import { rm, rename } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { root } from "../config.js";
import { measured, RelateStore } from "../db/relate.js";
import { initSchema } from "../db/schema.js";
import { descriptor } from "../domain/embeddings.js";
import { GarmentInputSchema, type GarmentInput } from "../domain/types.js";
import { embedText } from "../services/aiService.js";
import { GarmentService } from "../services/garmentService.js";

export const samClosetItems: GarmentInput[] = [
  {
    name: "Tobacco Suede Trucker Jacket",
    slot: "outerwear",
    category: "trucker jacket",
    primaryColor: "tan",
    fabric: "suede",
    fabricWeight: "mid",
    pattern: "solid",
    fit: "relaxed",
    formality: 3,
    waterResistant: false,
    styleTags: ["heritage", "warm"],
    occasions: ["casual", "smart_casual", "date_night"],
    weatherBands: ["cool", "mild"],
    pitToPitCm: 61,
    lengthCm: 65,
    sleeveCm: 64,
    available: true,
  },
  {
    name: "Midnight Wool Tuxedo Jacket",
    slot: "outerwear",
    category: "dinner jacket",
    primaryColor: "navy",
    fabric: "barathea wool",
    fabricWeight: "mid",
    pattern: "solid",
    fit: "regular",
    formality: 5,
    waterResistant: false,
    styleTags: ["formal", "tailored"],
    occasions: ["formal", "date_night"],
    weatherBands: ["cool", "mild"],
    pitToPitCm: 59.5,
    lengthCm: 74,
    sleeveCm: 64,
    available: true,
  },
  {
    name: "Slim Olive Field Jacket",
    slot: "outerwear",
    category: "field jacket",
    primaryColor: "olive",
    fabric: "cotton ripstop",
    fabricWeight: "mid",
    pattern: "solid",
    fit: "slim",
    formality: 2,
    waterResistant: true,
    styleTags: ["utility"],
    occasions: ["casual", "smart_casual"],
    weatherBands: ["cool", "mild"],
    pitToPitCm: 56,
    lengthCm: 72,
    sleeveCm: 62,
    available: true,
  },
  {
    name: "Cream Cable-Knit Crewneck",
    slot: "mid_layer",
    category: "sweater",
    primaryColor: "cream",
    fabric: "lambswool",
    fabricWeight: "heavy",
    pattern: "textured",
    fit: "regular",
    formality: 3,
    waterResistant: false,
    styleTags: ["heritage", "cozy"],
    occasions: ["casual", "smart_casual", "date_night", "work"],
    weatherBands: ["cold", "cool"],
    pitToPitCm: 56,
    lengthCm: 68,
    sleeveCm: 63,
    available: true,
  },
  {
    name: "Sand Linen Camp-Collar Shirt",
    slot: "base_top",
    category: "camp shirt",
    primaryColor: "cream",
    fabric: "linen",
    fabricWeight: "light",
    pattern: "solid",
    fit: "relaxed",
    formality: 2,
    waterResistant: false,
    styleTags: ["summer", "relaxed"],
    occasions: ["casual", "smart_casual", "date_night"],
    weatherBands: ["mild", "warm", "hot"],
    pitToPitCm: 54,
    lengthCm: 70,
    sleeveCm: 25,
    available: true,
  },
  {
    name: "Slate Pleated Linen Trousers",
    slot: "bottom",
    category: "trousers",
    primaryColor: "gray",
    fabric: "linen blend",
    fabricWeight: "light",
    pattern: "solid",
    fit: "relaxed",
    formality: 3,
    waterResistant: false,
    styleTags: ["tailored", "summer"],
    occasions: ["work", "smart_casual", "date_night", "casual"],
    weatherBands: ["mild", "warm", "hot"],
    waistCm: 42,
    riseCm: 31,
    hemOpeningCm: 21,
    inseamCm: 77,
    available: true,
  },
  {
    name: "Black Patent Dress Oxfords",
    slot: "footwear",
    category: "oxfords",
    primaryColor: "black",
    fabric: "calfskin leather",
    fabricWeight: "mid",
    pattern: "solid",
    fit: "regular",
    formality: 5,
    waterResistant: false,
    styleTags: ["formal", "classic"],
    occasions: ["formal", "work", "date_night"],
    weatherBands: ["cold", "cool", "mild", "warm"],
    euSize: 43,
    available: true,
  },
  {
    name: "Charcoal Tech Running Tee",
    slot: "base_top",
    category: "athletic tee",
    primaryColor: "charcoal",
    fabric: "recycled poly",
    fabricWeight: "light",
    pattern: "solid",
    fit: "regular",
    formality: 1,
    waterResistant: false,
    styleTags: ["athletic"],
    occasions: ["athletic", "casual"],
    weatherBands: ["mild", "warm", "hot"],
    pitToPitCm: 53,
    lengthCm: 69,
    sleeveCm: 23,
    available: true,
  },
];

export async function seedFriendBundle(
  destination = join(root, "data/friend-closet.rl"),
) {
  const temp = destination + "-" + randomUUID() + ".rl";
  const store = new RelateStore(temp);
  try {
    await initSchema(store);
    const svc = new GarmentService(store);
    const items = samClosetItems.map((g) => GarmentInputSchema.parse(g));
    const embeddings = await Promise.all(
      items.map((g) => embedText(descriptor(g))),
    );
    await store.transaction((conn) => {
      const c = measured(conn);
      items.forEach((g, i) => svc.save(c, randomUUID(), g, embeddings[i]));
    });
    const counts = (
      await store.runQuery(
        "MATCH (n) WITH count(n) AS nodes MATCH ()-[r]->() RETURN nodes, count(r) AS edges",
      )
    ).rows[0];
    await store.close();
    await rename(temp, destination);
    return counts;
  } finally {
    await store.close().catch(() => {});
    await rm(temp, { force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  console.log(await seedFriendBundle());
}
