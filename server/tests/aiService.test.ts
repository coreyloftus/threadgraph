import { expect, it, vi } from "vitest";
import {
  analyzeGarmentPhoto,
  generateLookbookImage,
} from "../src/services/aiService.js";
const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }));
vi.mock("../src/config.js", () => ({
  config: {
    AI_MODE: "auto",
    GEMINI_API_KEY: "test",
    geminiImageModel: "image-model",
  },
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

it("sends SVG garment descriptions with a raster reference to the image model", async () => {
  const buffer = Buffer.from("reference");
  const inlineData = { mimeType: "image/png", data: buffer.toString("base64") };
  generateContent.mockResolvedValueOnce({
    candidates: [{ content: { parts: [{ inlineData }] } }],
  });
  const swatch = {
    name: "cream",
    slot: "base_top",
    hex: "#fff3d7",
    swatchCode: "11-0604 TCX",
  };
  const garment = {
    ...swatch,
    name: "Cream Oxford Shirt",
    category: "oxford",
    fabric: "cotton",
    fit: "regular",
    primaryColor: "cream",
    measurements: { lengthCm: 73 },
    photoPath: "demo-oxford.svg",
  };
  const result = await generateLookbookImage({
    profile: { buffer, mimeType: "image/png" },
    garments: [garment],
    swatches: [swatch],
  });
  expect(result).toEqual({ ok: true, buffer, mimeType: "image/png" });
  expect(generateContent).toHaveBeenLastCalledWith({
    model: "image-model",
    contents: [
      { text: expect.stringContaining(swatch.swatchCode) },
      { inlineData },
      { text: expect.stringContaining("Cream Oxford Shirt") },
    ],
    config: {
      responseModalities: ["TEXT", "IMAGE"],
      imageConfig: { aspectRatio: "3:4" },
    },
  });
});
