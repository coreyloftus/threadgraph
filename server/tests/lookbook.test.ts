import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import * as ai from "../src/services/aiService.js";
import { closet } from "./closet.js";
let dir: string, f: Awaited<ReturnType<typeof closet>>;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "textiles-"));
  f = await closet(dir);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await f.store.close();
  await rm(dir, { recursive: true, force: true });
});
const recommend = async () =>
  (
    await (
      await f.post("outfits/recommend", {
        occasion: "casual",
        weather: "cold",
        rain: true,
      })
    ).json()
  ).outfits[0];
const png = () =>
  sharp({ create: { width: 3, height: 4, channels: 3, background: "#fff" } })
    .png()
    .toBuffer();
function upload(bytes: Uint8Array, type: string) {
  const data = new FormData();
  data.set("photo", new Blob([new Uint8Array(bytes)], { type }), "user-image");
  return f.app.request("/api/profile/photo", { method: "POST", body: data });
}
it("persists all 16 textile codes and recommends deduplicated graph swatches", async () => {
  const { rows } = await f.store.runQuery(
    "MATCH (c:Color) RETURN c.swatchCode AS code",
  );
  expect(new Set(rows.map((r) => r.code)).size).toBe(16);
  expect((await recommend()).swatches).toEqual([
    {
      name: "cream",
      hex: "#fff3d7",
      swatchCode: "11-0604 TCX",
      slot: "outerwear",
    },
  ]);
});
it("validates and replaces local references and rejects traversal", async () => {
  const get = async () => (await f.app.request("/api/profile/photo")).json();
  expect(await get()).toMatchObject({ hasPhoto: false, updatedAt: null });
  const image = await png();
  expect((await upload(image, "image/svg+xml")).status).toBe(400);
  expect((await upload(image, "image/jpeg")).status).toBe(400);
  const saved = await (await upload(image, "image/png")).json();
  expect(saved.photoUrl).toMatch(/^\/photos\/profile\.png\?v=/);
  expect(await get()).toMatchObject({
    ...saved,
    updatedAt: expect.any(String),
  });
  expect(
    (await f.app.request(saved.photoUrl)).headers.get("content-type"),
  ).toBe("image/png");
  expect(
    (await f.app.request("/photos/lookbooks/..%2fprofile.png")).status,
  ).toBe(404);
  expect(
    (await upload(await sharp(image).jpeg().toBuffer(), "image/jpeg")).status,
  ).toBe(200);
  expect((await f.app.request(saved.photoUrl)).status).toBe(404);
  await f.app.request("/api/profile/photo", { method: "DELETE" });
  expect(await get()).toMatchObject({ hasPhoto: false, photoUrl: null });
});
it("uses a swatch board offline and reuses a generated studio portrait across requests", async () => {
  const { garmentIds } = await recommend();
  const compose = async (ids = garmentIds) =>
    await (await f.post("outfits/lookbook", { garmentIds: ids })).json();
  expect(await compose()).toMatchObject({
    lookbookUrl: null,
    source: "swatch_card",
    cached: false,
  });
  const spy = vi
    .spyOn(ai, "generateLookbookImage")
    .mockResolvedValueOnce({
      ok: true,
      buffer: await png(),
      mimeType: "image/png",
    });
  const studio = await compose();
  expect(studio).toMatchObject({ source: "gemini", cached: false });
  const asset = await f.app.request(studio.lookbookUrl);
  expect(asset.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(await compose([...garmentIds].reverse())).toMatchObject({
    cached: true,
    lookbookUrl: studio.lookbookUrl,
  });
  expect(spy).toHaveBeenCalledTimes(1);
  expect((await recommend()).lookbookUrl).toBe(studio.lookbookUrl);
  await upload(await png(), "image/png");
  expect(await compose()).toMatchObject({
    cached: true,
    lookbookUrl: studio.lookbookUrl,
  });
  spy.mockResolvedValueOnce({
    ok: true,
    buffer: await png(),
    mimeType: "image/png",
  });
  const user = await compose();
  expect(user.lookbookUrl).not.toBe(studio.lookbookUrl);
  expect((await recommend()).lookbookUrl).toBe(user.lookbookUrl);
  // Failed regenerate keeps the active user lookbook and surfaces the error
  spy.mockResolvedValueOnce({
    ok: false,
    reason: "error",
    error: "rate limited",
  });
  const regen = await (
    await f.post("outfits/lookbook", {
      garmentIds,
      forceRegenerate: true,
    })
  ).json();
  expect(regen).toMatchObject({
    lookbookUrl: user.lookbookUrl,
    cached: true,
    message: "Gemini image failed: rate limited",
  });
});
