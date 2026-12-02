import { Hono } from "hono";
import { InsightsService, trip } from "../services/insightsService.js";
export function insightsRoutes(service: InsightsService) {
  const app = new Hono();
  app.get("/gaps", async (c) => c.json(await service.gaps()));
  app.post("/capsule", async (c) =>
    c.json(await service.capsule(trip.parse(await c.req.json()))),
  );
  app.get("/stats", async (c) => c.json(await service.stats()));
  return app;
}
