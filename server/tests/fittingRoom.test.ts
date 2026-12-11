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
      buyAdvice: { confidence: number; verdict: string };
    };
    expect(data.receipt.rolledBack).toBe(true);
    expect(data.receipt.nodesBefore).toBe(data.receipt.nodesAfter);
    expect(data.buyAdvice.confidence).toBeGreaterThan(0);

    const evalRes = await app.request("/api/try-on/evaluate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        description:
          "Poshmark charcoal lightweight pleated linen trousers, 16.5 in flat waist, 12 in rise, hot summer work and date night",
      }),
    });
    expect(evalRes.status).toBe(200);
    const evaluated = (await evalRes.json()) as {
      explicitMeasurements: boolean;
      buyAdvice: { confidence: number; missingPiece: boolean; verdict: string };
      tryOn: {
        garment: { slot: string; waistCm?: number; riseCm?: number };
        receipt: { rolledBack: boolean; nodesBefore: number; nodesAfter: number };
      };
    };
    expect(evaluated.explicitMeasurements).toBe(true);
    expect(evaluated.tryOn.garment.slot).toBe("bottom");
    expect(evaluated.tryOn.garment.waistCm).toBeCloseTo(41.9, 1);
    expect(evaluated.tryOn.receipt.rolledBack).toBe(true);
    expect(evaluated.tryOn.receipt.nodesBefore).toBe(
      evaluated.tryOn.receipt.nodesAfter,
    );
    expect(evaluated.buyAdvice.missingPiece).toBe(true);
    expect(evaluated.buyAdvice.confidence).toBeGreaterThanOrEqual(70);

    const declutterRes = await app.request("/api/declutter");
    expect(declutterRes.status).toBe(200);
    const declutter = (await declutterRes.json()) as {
      candidates: { id: string; sellConfidence: number; overlapWith: unknown }[];
      totalGarments: number;
    };
    expect(declutter.totalGarments).toBe(24);
    expect(declutter.candidates.length).toBe(24);
    expect(declutter.candidates[0].sellConfidence).toBeGreaterThan(50);

    const simRes = await app.request("/api/declutter/simulate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: declutter.candidates[0].id }),
    });
    expect(simRes.status).toBe(200);
    const sim = (await simRes.json()) as {
      receipt: { nodesBefore: number; nodesInside: number; nodesAfter: number; rolledBack: boolean };
    };
    expect(sim.receipt.rolledBack).toBe(true);
    expect(sim.receipt.nodesInside).toBe(sim.receipt.nodesBefore - 1);
    expect(sim.receipt.nodesBefore).toBe(sim.receipt.nodesAfter);

    const flipRes = await app.request("/api/outfits/flipbook", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ shuffle: true }),
    });
    expect(flipRes.status).toBe(200);
    const flip = (await flipRes.json()) as {
      verdict: { coordinated: boolean; score: number };
      compatible: { outerwear: string[]; base_top: string[]; bottom: string[]; footwear: string[] };
    };
    expect(flip.verdict.coordinated).toBe(true);
    expect(flip.compatible.base_top.length).toBeGreaterThan(0);
    expect(flip.compatible.bottom.length).toBeGreaterThan(0);
  });
});
