import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  GarmentService,
  photoLimit,
  validatePhoto,
} from "../services/garmentService.js";
import { analyzeGarmentPhoto } from "../services/aiService.js";
import { slots, occasions } from "../domain/types.js";
import { colors } from "../domain/colorTheory.js";
export function garmentRoutes(service: GarmentService) {
  const app = new Hono();
  app.use("*", bodyLimit({ maxSize: photoLimit + 128 * 1024 }));
  app.get("/", async (c) => {
    const filters = z
      .strictObject({
        slot: z.enum(slots).optional(),
        color: z.enum(colors).optional(),
        occasion: z.enum(occasions).optional(),
        available: z
          .enum(["true", "false"])
          .transform((s) => s === "true")
          .optional(),
      })
      .parse(c.req.query());
    return c.json({
      garments: await service.list(filters as Record<string, string | boolean>),
    });
  });
  app.post("/analyze", async (c) => {
    const form = await c.req.parseBody();
    const photo = form.photo ?? form.image;
    if (!(photo instanceof File))
      throw new HTTPException(400, { message: "Missing photo" });
    validatePhoto(photo);
    const draft = await analyzeGarmentPhoto(
      Buffer.from(await photo.arrayBuffer()),
      photo.type,
      photo.name,
    );
    return c.json({ ...draft, photoUrl: await service.savePhoto(photo, true) });
  });
  app.post("/", async (c) => {
    if (c.req.header("content-type")?.startsWith("multipart/form-data")) {
      const form = await c.req.parseBody();
      const photo = form.photo ?? form.image;
      if (!(photo instanceof File))
        throw new HTTPException(400, { message: "Missing photo" });
      const fields = form.fields ?? form.garment;
      if (typeof fields !== "string")
        throw new HTTPException(400, {
          message: "Missing garment JSON fields",
        });
      return c.json(
        await service.createGarment(JSON.parse(fields), photo),
        201,
      );
    }
    return c.json(await service.createGarment(await c.req.json()), 201);
  });
  app.get("/:id", async (c) => c.json(await service.detail(c.req.param("id"))));
  app.patch("/:id", async (c) =>
    c.json(await service.updateGarment(c.req.param("id"), await c.req.json())),
  );
  app.delete("/:id", async (c) => {
    await service.deleteGarment(c.req.param("id"));
    return c.body(null, 204);
  });
  return app;
}
