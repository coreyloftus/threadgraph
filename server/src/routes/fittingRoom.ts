import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { randomUUID } from "node:crypto";
import { access, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root } from "../config.js";
import { FittingRoomService, scoreBuyConfidence } from "../services/fittingRoomService.js";
import { shopRack } from "../services/shopRack.js";
import { validatePhoto } from "../services/garmentService.js";

const RL_LIMIT = 20 * 1024 * 1024;

export function fittingRoomRoutes(service: FittingRoomService) {
  const app = new Hono();

  app.get("/try-on/rack", (c) => c.json({ items: shopRack }));

  app.post("/try-on", async (c) => {
    const body = await c.req.json();
    const tryOn = await service.tryOn(body);
    return c.json({ ...tryOn, buyAdvice: scoreBuyConfidence(tryOn) });
  });

  app.post("/try-on/evaluate", async (c) => {
    const ct = c.req.header("content-type") ?? "";
    if (ct.includes("multipart/form-data")) {
      const form = await c.req.formData();
      const description = String(form.get("description") ?? "").trim();
      const file = form.get("photo");
      let image: Buffer | undefined;
      let mimeType: string | undefined;
      let filename: string | undefined;
      if (file instanceof File && file.size > 0) {
        validatePhoto(file);
        image = Buffer.from(await file.arrayBuffer());
        mimeType = file.type;
        filename = file.name;
      }
      if (!description && !image) {
        throw new HTTPException(400, {
          message: "Describe the item or upload a screenshot.",
        });
      }
      return c.json(
        await service.evaluateListing({
          description,
          image,
          mimeType,
          filename,
        }),
      );
    }
    const body = (await c.req.json().catch(() => ({}))) as {
      description?: string;
    };
    const description = String(body.description ?? "").trim();
    if (!description) {
      throw new HTTPException(400, {
        message: "Describe the item or upload a screenshot.",
      });
    }
    return c.json(await service.evaluateListing({ description }));
  });

  app.get("/declutter", async (c) => c.json(await service.declutter()));

  app.post("/declutter/simulate", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { id?: string };
    if (!body.id) {
      throw new HTTPException(400, { message: "Provide a garment id." });
    }
    try {
      return c.json(await service.simulateRemoval(body.id));
    } catch {
      throw new HTTPException(404, { message: "Garment not found" });
    }
  });

  app.post("/borrow", async (c) => {
    const ct = c.req.header("content-type") ?? "";
    if (ct.includes("multipart/form-data")) {
      const form = await c.req.formData();
      const file = form.get("file");
      if (!(file instanceof File) || !file.size || file.size > RL_LIMIT) {
        throw new HTTPException(400, {
          message: "Upload a .rl Relate closet file up to 20 MB.",
        });
      }
      const temp = join(tmpdir(), `threadgraph-borrow-${randomUUID()}.rl`);
      try {
        await writeFile(temp, Buffer.from(await file.arrayBuffer()), {
          flag: "wx",
        });
        const label = file.name.replace(/\.rl$/i, "") || "Friend's closet";
        return c.json(await service.borrowFromStore(temp, label));
      } catch (e) {
        if (e instanceof HTTPException) throw e;
        throw new HTTPException(400, {
          message:
            "Could not open that .rl file with this Relate SDK version. Export from Threadgraph or use Sam's bundled closet.",
        });
      } finally {
        await rm(temp, { force: true });
      }
    }

    const body = (await c.req.json().catch(() => ({}))) as { demo?: boolean };
    if (!body.demo) {
      throw new HTTPException(400, {
        message: "Pass { demo: true } or upload a .rl file.",
      });
    }
    const demoPath = join(root, "data/friend-closet.rl");
    try {
      await access(demoPath);
    } catch {
      throw new HTTPException(404, {
        message: "Bundled friend-closet.rl not found.",
      });
    }
    return c.json(await service.borrowFromStore(demoPath, "Sam's Closet"));
  });

  app.get("/closet.rl", async (c) => {
    const temp = join(tmpdir(), `threadgraph-export-${randomUUID()}.rl`);
    try {
      await service.exportLiveBundle(temp);
      const bytes = await readFile(temp);
      return c.body(new Uint8Array(bytes), 200, {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": 'attachment; filename="my-threadgraph-closet.rl"',
        "X-Content-Type-Options": "nosniff",
      });
    } finally {
      await rm(temp, { force: true });
    }
  });

  return app;
}
