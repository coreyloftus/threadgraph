import { Hono } from "hono";
import {
  OutfitService,
  recommendation,
  lookbook,
  wear,
  feedback,
} from "../services/outfitService.js";
import {
  FlipbookService,
  flipbookRequest,
} from "../services/flipbookService.js";
export function outfitRoutes(service: OutfitService) {
  const app = new Hono();
  const flipbook = new FlipbookService(service.store);
  app.post("/flipbook", async (c) =>
    c.json(await flipbook.evaluate(flipbookRequest.parse(await c.req.json()))),
  );
  app.post("/lookbook", async (c) =>
    c.json(await service.lookbook(lookbook.parse(await c.req.json()))),
  );
  app.post("/recommend", async (c) =>
    c.json(await service.recommend(recommendation.parse(await c.req.json()))),
  );
  app.post("/log", async (c) =>
    c.json(await service.log(wear.parse(await c.req.json())), 201),
  );
  app.post("/feedback", async (c) =>
    c.json(await service.feedback(feedback.parse(await c.req.json()))),
  );
  return app;
}
