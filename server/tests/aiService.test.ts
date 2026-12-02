import { expect, it, vi } from "vitest";
import { analyzeGarmentPhoto } from "../src/services/aiService.js";
const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }));
vi.mock("../src/config.js", () => ({
  config: { AI_MODE: "auto", GEMINI_API_KEY: "test" },
}));
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent };
  },
}));
it.each(["quota", "invalid draft"])(
  "returns an editable draft on %s",
  async (failure) => {
    if (failure === "quota")
      generateContent.mockRejectedValueOnce(new Error("quota exceeded"));
    else generateContent.mockResolvedValueOnce({ text: "{}" });
    const draft = await analyzeGarmentPhoto(
      Buffer.from("test"),
      "image/png",
      "olive-jacket.png",
    );
    expect(draft).toMatchObject({
      aiMode: "offline",
      aiError: expect.any(String),
      slot: "outerwear",
      primaryColor: "olive",
      measurementsApproximate: true,
    });
  },
);
