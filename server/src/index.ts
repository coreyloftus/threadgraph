import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { ZodError } from "zod";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import { seedDemo } from "./services/seedService.js";
import { root, config } from "./config.js";
import { getStore } from "./db/relate.js";
import { initSchema } from "./db/schema.js";
import { garmentRoutes } from "./routes/garments.js";
import { GarmentService } from "./services/garmentService.js";
import { profileRoutes } from "./routes/profile.js";
import { outfitRoutes } from "./routes/outfits.js";
import { insightsRoutes } from "./routes/insights.js";
import { graphRoutes } from "./routes/graph.js";
import { OutfitService } from "./services/outfitService.js";
import { InsightsService } from "./services/insightsService.js";
import { FittingRoomService } from "./services/fittingRoomService.js";
import { fittingRoomRoutes } from "./routes/fittingRoom.js";
export function createApp(service = new GarmentService()) {
  const app = new Hono();
  app.get("/api/health", (c) => c.json({ status: "ok" }));
  app.route("/api/garments", garmentRoutes(service));
  app.route(
    "/api/outfits",
    outfitRoutes(new OutfitService(service.store, service.photoDir)),
  );
  app.route(
    "/api/insights",
    insightsRoutes(new InsightsService(service.store)),
  );
  app.route("/api/graph", graphRoutes(service.store));
  app.route("/api/profile", profileRoutes(service.photoDir));
  app.route(
    "/api",
    fittingRoomRoutes(new FittingRoomService(service.store, service.photoDir)),
  );
  for (const route of ["/photos/:file", "/photos/lookbooks/:file"] as const)
    app.get(route, async (c) => {
      const name = c.req.param("file");
      if (!/^[\w-]+\.(jpg|jpeg|png|webp|svg)$/i.test(name)) return c.notFound();
      try {
        const nested = c.req.path.startsWith("/photos/lookbooks/");
        if (nested && !/^[\w-]+\.png$/i.test(name)) return c.notFound();
        const data = await readFile(
          join(service.photoDir, nested ? "lookbooks" : "", name),
        );
        const ext = name.split(".").pop()?.toLowerCase();
        return c.body(new Uint8Array(data), 200, {
          "Content-Type":
            "image/" +
            (ext === "jpg" ? "jpeg" : ext === "svg" ? "svg+xml" : ext),
          "X-Content-Type-Options": "nosniff",
        });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return c.notFound();
        throw e;
      }
    });
  for (const path of [
    "/assets/*",
    "/manifest.webmanifest",
    "/icon.svg",
    "/sw.js",
  ])
    app.get(path, serveStatic({ root: join(root, "web/dist") }));
  for (const path of ["/", "/closet", "/add", "/try", "/insights", "/graph"])
    app.get(path, serveStatic({ path: join(root, "web/dist/index.html") }));
  app.onError((error, c) => {
    if (error instanceof HTTPException)
      return c.json({ error: error.message }, error.status);
    if (error instanceof ZodError)
      return c.json(
        {
          error: "Invalid request",
          details: error.issues
            .map((i) =>
              [i.path.join("."), i.message].filter(Boolean).join(": "),
            )
            .join(". "),
        },
        400,
      );
    if (error instanceof SyntaxError)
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
  if (
    !(await store.runQuery("MATCH (g:Garment) RETURN count(g) AS count"))
      .rows[0].count
  )
    await seedDemo(store);
  const server = serve({ fetch: createApp().fetch, port: config.PORT });
  const shutdown = () =>
    server.close(async () => {
      await store.close();
    });
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
