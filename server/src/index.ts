import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { ZodError } from "zod";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { config } from "./config.js";
import { getStore } from "./db/relate.js";
import { initSchema } from "./db/schema.js";
import { garmentRoutes } from "./routes/garments.js";
import { GarmentService } from "./services/garmentService.js";
export function createApp(service = new GarmentService()) {
  const app = new Hono();
  app.get("/api/health", (c) => c.json({ status: "ok" }));
  app.route("/api/garments", garmentRoutes(service));
  app.get("/photos/:file", async (c) => {
    const name = c.req.param("file");
    if (!/^[\w-]+\.(jpg|jpeg|png|webp|svg)$/i.test(name)) return c.notFound();
    try {
      const data = await readFile(join(service.photoDir, name));
      const ext = name.split(".").pop();
      return c.body(new Uint8Array(data), 200, {
        "Content-Type":
          "image/" + (ext === "jpg" ? "jpeg" : ext === "svg" ? "svg+xml" : ext),
        "X-Content-Type-Options": "nosniff",
      });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return c.notFound();
      throw e;
    }
  });
  app.onError((error, c) => {
    if (error instanceof HTTPException)
      return c.json({ error: error.message }, error.status);
    if (error instanceof ZodError || error instanceof SyntaxError)
      return c.json({ error: "Invalid request", details: error.message }, 400);
    console.error(error);
    return c.json({ error: "Internal server error" }, 500);
  });
  return app;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const store = getStore();
  await initSchema(store);
  const server = serve({ fetch: createApp().fetch, port: config.PORT });
  const shutdown = () =>
    server.close(async () => {
      await store.close();
    });
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
