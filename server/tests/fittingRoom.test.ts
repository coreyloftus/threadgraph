import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RelateStore } from "../src/db/relate.js";
import { initSchema } from "../src/db/schema.js";
import { seedDemo } from "../src/services/seedService.js";
import { GarmentService } from "../src/services/garmentService.js";
import { FittingRoomService } from "../src/services/fittingRoomService.js";
import { shopRack } from "../src/services/shopRack.js";
import { seedFriendBundle } from "../src/scripts/seedFriend.js";
import { createApp } from "../src/index.js";

describe("FittingRoomService & Borrow a Closet", () => {
  let dir: string;
  let store: RelateStore;
  let fitting: FittingRoomService;
  let app: ReturnType<typeof createApp>;
  let friendFile: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "tg-fitting-"));
    store = new RelateStore(join(dir, "wardrobe"));
    await initSchema(store);
    await seedDemo(store, join(dir, "photos"));
    const garments = new GarmentService(store, join(dir, "photos"));
    fitting = new FittingRoomService(store, join(dir, "photos"));
    app = createApp(garments);
    friendFile = join(dir, "friend.rl");
    await seedFriendBundle(friendFile);
  });

  afterAll(async () => {
    await store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("rolls back try-on cleanly and increases sweater layers & outfits as chest widens", async () => {
    const blazer = shopRack[0].garment;
    const small = await fitting.tryOn({ ...blazer, pitToPitCm: 57 });
    const xl = await fitting.tryOn({ ...blazer, pitToPitCm: 60.5 });

    expect(small.receipt.rolledBack).toBe(true);
    expect(small.receipt.nodesBefore).toBe(small.receipt.nodesAfter);
    expect(small.receipt.edgesBefore).toBe(small.receipt.edgesAfter);
    expect(small.receipt.nodesInside).toBe(small.receipt.nodesBefore + 1);
    expect(small.receipt.vectorSeesVirtual).toBe(true);

    expect(small.summary.sweatersFit).toBe(0);
    expect(xl.summary.sweatersFit).toBe(4);
    expect(xl.summary.unlockedOutfits).toBeGreaterThan(
      small.summary.unlockedOutfits,
    );
    expect(small.blockedLayers.length).toBeGreaterThan(0);
    expect(small.closestOwned[0]?.name).toBe("Navy Wool Topcoat");
  });

  it("borrows from a separate .rl file read-only without mutating either store", async () => {
    const res = await fitting.borrowFromStore(friendFile, "Sam's Closet");
    expect(res.totalFriendPieces).toBe(8);
    expect(res.nodesBefore).toBe(res.nodesAfter);
    expect(res.edgesBefore).toBe(res.edgesAfter);
    expect(res.myStoreUnchanged).toBe(true);
    expect(res.friendStoreUnchanged).toBe(true);
    expect(res.evaluated[0].unlockedOutfits).toBeGreaterThan(0);

    const slimJacket = res.evaluated.find(
      (e) => e.garment.name === "Slim Olive Field Jacket",
    );
    const trucker = res.evaluated.find(
      (e) => e.garment.name === "Tobacco Suede Trucker Jacket",
    );
    expect(trucker!.sweatersFit).toBeGreaterThan(slimJacket!.sweatersFit);
  });

  it("exposes /api/try-on/rack and /api/try-on routes", async () => {
    const rackRes = await app.request("/api/try-on/rack");
    expect(rackRes.status).toBe(200);
    const rack = (await rackRes.json()) as { items: unknown[] };
    expect(rack.items.length).toBe(6);

    const tryRes = await app.request("/api/try-on", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(shopRack[0].garment),
    });
    expect(tryRes.status).toBe(200);
    const data = (await tryRes.json()) as {
      receipt: { rolledBack: boolean; nodesBefore: number; nodesAfter: number };
    };
    expect(data.receipt.rolledBack).toBe(true);
    expect(data.receipt.nodesBefore).toBe(data.receipt.nodesAfter);
  });
});
