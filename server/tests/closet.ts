import { vi } from "vitest";
vi.hoisted(() => {
  process.env.AI_MODE = "offline";
});
import { RelateStore } from "../src/db/relate.js";
import { initSchema } from "../src/db/schema.js";
import { GarmentService } from "../src/services/garmentService.js";
import { createApp } from "../src/index.js";
import { occasions, weathers, type Garment } from "../src/domain/types.js";
export async function closet(photoDir?: string) {
  const store = new RelateStore(":memory:");
  const service = new GarmentService(store, photoDir);
  await initSchema(store);
  const garments: Omit<Garment, "embedding">[] = [];
  for (const [name, slot, pitToPitCm] of [
    ["tee", "base_top", 52],
    ["shirt", "base_top", 53],
    ["sweater", "mid_layer", 56],
    ["coat", "outerwear", 61],
    ["shell", "outerwear", 60],
    ["jeans", "bottom", 0],
    ["boots", "footwear", 0],
  ] as const) {
    const { garment } = await service.createGarment({
      name,
      slot,
      category: slot,
      primaryColor: "cream",
      fabric: "cotton",
      fabricWeight: "mid",
      pattern: "solid",
      fit: "regular",
      formality: 2,
      waterResistant: name === "shell",
      styleTags: [],
      occasions,
      weatherBands: weathers,
      ...(pitToPitCm
        ? { pitToPitCm, lengthCm: 68 }
        : slot === "bottom"
          ? { waistCm: 42, riseCm: 30 }
          : {}),
    });
    garments.push(garment);
  }
  const app = createApp(service);
  const post = (url: string, body: unknown) =>
    app.request("/api/" + url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  return { store, service, garments, app, post };
}
