import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { config } from "../config.js";
import { GarmentDraftSchema } from "../domain/types.js";
import { colors } from "../domain/colorTheory.js";
import { normalizeVector, deterministicEmbed } from "../domain/embeddings.js";
const ai =
  config.AI_MODE !== "offline" && config.GEMINI_API_KEY
    ? new GoogleGenAI({ apiKey: config.GEMINI_API_KEY })
    : null;
function offlineDraft(filename: string) {
  const hint = filename
    .replace(/\.[^.]*$/, "")
    .toLowerCase()
    .replace(/[-_]/g, " ");
  const categories = [
    ["jacket|coat|blazer", "outerwear", "jacket"],
    ["sweater|hoodie|cardigan", "mid_layer", "sweater"],
    ["jeans|chinos|trousers|shorts|pants", "bottom", "trousers"],
    ["boots|sneakers|loafers", "footwear", "shoes"],
    ["belt|scarf", "accessory", "accessory"],
  ];
  const match = categories.find(([pattern]) => new RegExp(pattern).test(hint));
  const slot = match?.[1] ?? "base_top";
  return GarmentDraftSchema.parse({
    name: hint.trim().slice(0, 200) || "New garment",
    slot,
    category: match?.[2] ?? "t_shirt",
    primaryColor:
      colors.find((c) => hint.includes(c.replace("_", " "))) ?? "gray",
    fabric: slot === "footwear" ? "leather" : "cotton",
    fabricWeight: slot === "outerwear" ? "heavy" : "mid",
    pattern: "solid",
    fit: "regular",
    formality: 2,
    waterResistant: false,
    styleTags: ["everyday"],
    occasions: ["casual"],
    weatherBands: slot === "outerwear" ? ["cool", "cold"] : ["mild"],
    suggestedMeasurementsCm:
      slot === "bottom"
        ? { waistCm: 42, riseCm: 29, inseamCm: 78 }
        : ["footwear", "accessory"].includes(slot)
          ? {}
          : {
              pitToPitCm:
                slot === "outerwear" ? 60 : slot === "mid_layer" ? 57 : 53,
              lengthCm: 70,
            },
  });
}
export async function analyzeGarmentPhoto(
  image: Buffer,
  mimeType: string,
  filenameHint = "Garment",
) {
  if (!ai)
    return {
      ...offlineDraft(filenameHint),
      aiMode: "offline" as const,
      measurementsApproximate: true,
    };
  try {
    const result = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          text: "Describe this garment for an editable wardrobe draft. Suggest approximate defaults only, in flat centimeters.",
        },
        { inlineData: { mimeType, data: image.toString("base64") } },
      ],
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(GarmentDraftSchema),
      },
    });
    return {
      ...GarmentDraftSchema.parse(JSON.parse(result.text ?? "{}")),
      aiMode: "gemini" as const,
      measurementsApproximate: true,
    };
  } catch (error) {
    return {
      ...offlineDraft(filenameHint),
      aiMode: "offline" as const,
      measurementsApproximate: true,
      aiError: error instanceof Error ? error.message : "Photo analysis failed",
    };
  }
}
export async function embedText(text: string) {
  if (ai) {
    try {
      const r = await ai.models.embedContent({
        model: "gemini-embedding-001",
        contents: text,
        config: { outputDimensionality: 256 },
      });
      return normalizeVector(r.embeddings?.[0]?.values ?? []);
    } catch {
      /* Offline vectors also support transient provider failures. */
    }
  }
  return deterministicEmbed(text);
}
type Evidence = {
  edges: { type: string; properties: Record<string, unknown> }[];
};
export async function generateStylistNote(subgraph: Evidence, prompt: string) {
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents:
          "Write two sentences using only the following outfit graph facts. Request: " +
          prompt +
          " Facts: " +
          JSON.stringify(subgraph),
      });
      if (response.text?.trim()) return response.text.trim();
    } catch {
      /* Use the same local explanation when the provider is unavailable. */
    }
  }
  const edge = (type: string) =>
    subgraph.edges.find((e) => e.type === type)?.properties;
  const scheme = String(
    edge("PAIRS_WITH")?.colorScheme ?? "coordinated",
  ).replaceAll("_", " ");
  const ease = edge("LAYERS_OVER")?.chestEaseCm;
  const silhouette = edge("PROPORTION_PAIRS")?.silhouetteRule;
  return `The color pairing follows a ${scheme} scheme. ${ease != null ? `The layer has ${ease} cm of chest ease` : silhouette ? `The cut gives the outfit ${silhouette}` : "The bottoms pair with both the top and the shoes"}.`;
}
