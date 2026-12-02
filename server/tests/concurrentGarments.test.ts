import { expect, it, vi } from "vitest";
import { closet } from "./closet.js";
import * as ai from "../src/services/aiService.js";
import { descriptor, deterministicEmbed } from "../src/domain/embeddings.js";

it("allows writes during embedding and preserves concurrent descriptor edits", async () => {
  const { store, service, garments } = await closet();
  const { id, ...data } = garments[0];
  const embed = vi.spyOn(ai, "embedText");
  try {
    for (const action of ["create", "update"]) {
      const started = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      embed.mockImplementationOnce(async (text) => {
        started.resolve();
        await resume.promise;
        return deterministicEmbed(text);
      });
      const pending =
        action === "create"
          ? service.createGarment(data)
          : service.updateGarment(id, { name: "new tee" });
      await started.promise;
      try {
        await service.updateGarment(
          id,
          action === "create" ? { available: false } : { fabric: "linen" },
        );
      } finally {
        resume.resolve();
      }
      await pending;
    }
    const { garment } = await service.detail(id);
    expect(garment).toMatchObject({
      available: false,
      fabric: "linen",
      name: "new tee",
    });
    const saved = await store.runQuery(
      "MATCH (g:Garment {id:$id}) RETURN g.embedding AS vector",
      { id },
    );
    expect(saved.rows[0].vector).toEqual(
      deterministicEmbed(descriptor(garment)),
    );
  } finally {
    embed.mockRestore();
    await store.close();
  }
});
