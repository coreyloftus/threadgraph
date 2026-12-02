import { expectMetrics } from "./metrics.js";
import { afterAll, beforeAll, it, expect, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { RelateStore } from "../src/db/relate.js";
import { initSchema } from "../src/db/schema.js";
vi.hoisted(() => {
  process.env.AI_MODE = "offline";
});
import { GarmentService } from "../src/services/garmentService.js";
import { createApp } from "../src/index.js";
const dir = await mkdtemp(join(tmpdir(), "threadgraph-"));
const path = join(dir, "wardrobe");
let store = new RelateStore(path);
const app = createApp(new GarmentService(store, join(dir, "photos")));
const api = "/api/garments";
const json = (method: string, obj: unknown) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(obj),
});
beforeAll(() => initSchema(store));
afterAll(async () => {
  await store.close();
  await rm(dir, { recursive: true, force: true });
});
it("analyzes, accepts both photo flows, rebuilds edges, filters, and persists on disk", async () => {
  const bytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD/8AAAAASUVORK5CYII=",
    "base64",
  );
  const photo = new File([bytes], "olive-jacket.png", { type: "image/png" });
  const form = new FormData();
  form.set("photo", photo);
  const analysis = await app.request(api + "/analyze", {
    method: "POST",
    body: form,
  });
  expect(analysis.status).toBe(200);
  const { aiMode, measurementsApproximate, suggestedMeasurementsCm, ...draft } =
    await analysis.json();
  expect(aiMode).toBe("offline");
  expect(measurementsApproximate).toBe(true);
  const base = await app.request(
    api,
    json("POST", { ...draft, slot: "base_top", pitToPitCm: 53 }),
  );
  expect(base.status).toBe(201);
  const created = await base.json();
  expectMetrics(created.engineMetrics, 7);
  const a = created.garment;
  expect(a).not.toHaveProperty("embedding");
  const image = await app.request(a.photoUrl);
  expect(Buffer.from(await image.arrayBuffer())).toEqual(bytes);
  await writeFile(join(dir, "photos", "TEST.JPG"), bytes);
  expect(
    (await app.request("/photos/TEST.JPG")).headers.get("content-type"),
  ).toBe("image/jpeg");
  const { photoUrl, ...attrs } = draft;
  form.set("fields", JSON.stringify({ ...attrs, pitToPitCm: 60 }));
  const outer = await app.request(api, { method: "POST", body: form });
  expect(outer.status).toBe(201);
  const { garment: b, edges } = await outer.json();
  expect(edges.layersOver).toBe(1);
  await store.runQuery(
    "MATCH (a:Garment {id:$a}),(b:Garment {id:$b}) CREATE (a)-[:CLASHES_WITH]->(b),(a)-[:WORN_WITH]->(b)",
    { a: a.id, b: b.id },
    { write: true },
  );
  const changed = await app.request(
    api + "/" + b.id,
    json("PATCH", { available: false, pitToPitCm: 52 }),
  );
  const updated = await changed.json();
  expectMetrics(updated.engineMetrics);
  expect(updated.garment).not.toHaveProperty("embedding");
  expect(updated.edges.layersOver).toBe(0);
  const edit = await app.request(
    api + "/" + b.id,
    json("PATCH", { notes: "Freshly patched" }),
  );
  expect((await edit.json()).garment.available).toBe(false);
  const bottomRes = await app.request(
    api,
    json("POST", {
      ...attrs,
      name: "Cropped trousers",
      slot: "bottom",
      riseCm: 30,
      primaryColor: "cream",
    }),
  );
  expect(bottomRes.status).toBe(201);
  const bottom = await bottomRes.json();
  expect(bottom.edges.pairsWith).toBe(2);
  expect(bottom.edges.proportionPairs).toBe(2);
  const detail = await app.request(api + "/" + b.id);
  expect(detail.status).toBe(200);
  const body = await detail.json();
  expectMetrics(body.engineMetrics, 3);
  expect(body.garment).not.toHaveProperty("embedding");
  expect(body.neighbors).toContainEqual(
    expect.objectContaining({ neighbor: a.id, name: a.name, slot: "base_top" }),
  );
  expect(body.neighbors.map((r: { type: string }) => r.type)).toEqual(
    expect.arrayContaining([
      "CLASHES_WITH",
      "WORN_WITH",
      "HAS_COLOR",
      "SUITS",
      "WEIGHT_FOR",
    ]),
  );
  const listed = await (
    await app.request(api + "?available=false&color=olive")
  ).json();
  expect(listed.garments).toHaveLength(1);
  expect(listed.garments[0]).not.toHaveProperty("embedding");
  expectMetrics(listed.engineMetrics, 1);
  expect(
    (await app.request(api + "/" + b.id, { method: "DELETE" })).status,
  ).toBe(204);
  expect((await app.request(b.photoUrl)).status).toBe(404);
  await store.close();
  store = new RelateStore(path);
  expect((await new GarmentService(store).detail(a.id)).garment.id).toBe(a.id);
});

it("rejects unsupported media, oversized uploads, and invalid fields", async () => {
  for (const file of [
    new File(["text"], "text.txt", { type: "text/plain" }),
    new File([new Uint8Array(10 * 1024 * 1024 + 1)], "large.png", {
      type: "image/png",
    }),
  ]) {
    const form = new FormData();
    form.set("photo", file);
    expect(
      (await app.request(api + "/analyze", { method: "POST", body: form }))
        .status,
    ).toBe(400);
  }
  expect(
    (await app.request(api, json("POST", { slot: "invalid" }))).status,
  ).toBe(400);
});
